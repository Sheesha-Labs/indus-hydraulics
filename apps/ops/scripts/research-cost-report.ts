/**
 * Supplier research cost report (S13-T07, C14 sizing): after two weeks of real use, confirm or change the research
 * cap (research.cap, USD 5 per enquiry + USD 3) and the per-sweep floor.
 *
 *   DATABASE_URL=<ops_app or read-only URL> bun scripts/research-cost-report.ts [--days 14]     (from apps/ops)
 *
 * Read-only: one connection, SELECTs only. Prints the mean, p50 and p90 cost per group-region sweep, per trade
 * group and per enquiry, the cost of the sweeps' model calls by model, and the share of runs that reached the cap.
 * Prints amounts and counts only — never an enquiry, client or supplier name.
 */
import { parseArgs } from 'node:util'
import { PrismaClient } from '@indus/ops-db'

const { values } = parseArgs({ options: { days: { type: 'string', default: '14' } } })
const days = Math.max(1, Number(values.days) || 14)

function stats(xs: number[]): { n: number; mean: string; p50: string; p90: string; max: string } {
  if (!xs.length) return { n: 0, mean: '—', p50: '—', p90: '—', max: '—' }
  const s = [...xs].sort((a, b) => a - b)
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))]!
  const f = (x: number) => x.toFixed(4)
  return {
    n: s.length,
    mean: f(s.reduce((a, b) => a + b, 0) / s.length),
    p50: f(at(0.5)),
    p90: f(at(0.9)),
    max: f(s.at(-1)!),
  }
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('Set DATABASE_URL (a read-only or ops_app URL).')
  const db = new PrismaClient({
    datasourceUrl: `${url}${url.includes('?') ? '&' : '?'}connection_limit=1`,
  })
  try {
    const since = new Date(Date.now() - days * 86_400_000)
    // Display arithmetic on figures already rounded to 6 dp; nothing here is stored or charged.
    const sweeps = await db.researchSweep.findMany({
      where: {
        startedAt: { gte: since },
        status: { in: ['done', 'stopped', 'budget_reached', 'failed'] },
      },
      select: {
        runId: true,
        tradeGroupId: true,
        enquiryId: true,
        costUsd: true,
        turns: true,
        status: true,
      },
    })
    const runs = await db.researchRun.findMany({
      where: { startedAt: { gte: since } },
      select: { id: true, status: true, extraAllowanceUsd: true },
    })
    const calls = await db.aiCall.groupBy({
      by: ['model'],
      where: { purpose: 'research', at: { gte: since } },
      _sum: { costUsd: true, webSearches: true },
      _count: { _all: true },
    })
    const sum = (rows: typeof sweeps, key: 'tradeGroupId' | 'enquiryId') => {
      const m = new Map<string, number>()
      for (const r of rows)
        m.set(`${r.runId}:${r[key]}`, (m.get(`${r.runId}:${r[key]}`) ?? 0) + Number(r.costUsd))
      return [...m.values()]
    }
    const capped = runs.filter(
      (r) => r.status === 'budget_reached' || Number(r.extraAllowanceUsd) > 0
    ).length
    console.log(
      `Supplier research · last ${days} days · ${runs.length} runs · ${sweeps.length} sweeps`
    )
    console.log(
      `${'per sweep (USD)'.padEnd(18)}${JSON.stringify(stats(sweeps.map((s) => Number(s.costUsd))))}`
    )
    console.log(
      `${'turns per sweep'.padEnd(18)}${JSON.stringify(stats(sweeps.map((s) => s.turns)))}`
    )
    console.log(
      `${'per group (USD)'.padEnd(18)}${JSON.stringify(stats(sum(sweeps, 'tradeGroupId')))}`
    )
    console.log(
      `${'per enquiry (USD)'.padEnd(18)}${JSON.stringify(stats(sum(sweeps, 'enquiryId')))}`
    )
    console.log(
      `runs at the cap    ${capped} of ${runs.length}${runs.length ? ` (${Math.round((capped / runs.length) * 100)} %)` : ''}`
    )
    for (const c of calls)
      console.log(
        `model ${c.model.padEnd(18)} calls ${c._count._all} · USD ${Number(c._sum.costUsd ?? 0).toFixed(4)} · searches ${c._sum.webSearches ?? 0}`
      )
  } finally {
    await db.$disconnect()
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
