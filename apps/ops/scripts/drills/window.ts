/**
 * S36-T05: open a fault window (anthropic 529 or zoho 429) for N minutes on the local fault proxy, then print a
 * timeline every 30 s from the console's /api/health (AI circuit, Zoho, active states) until the state clears.
 * Usage: tsx window.ts anthropic --minutes 16 · tsx window.ts zoho --minutes 10. Records a drill_run row.
 */
import { assertNonProduction } from './assert-non-production'
import { finishDrill, startDrill } from './record-drill'

assertNonProduction()
const target = process.argv[2] as 'anthropic' | 'zoho'
const minutes = Number(process.argv[process.argv.indexOf('--minutes') + 1] ?? 5)
if (target !== 'anthropic' && target !== 'zoho') {
  console.error('Usage: window.ts anthropic|zoho --minutes N')
  process.exit(2)
}
const PROXY = process.env.DRILL_PROXY_URL ?? 'http://localhost:8787'
const OPS = process.env.NEXT_PUBLIC_OPS_BASE_URL ?? 'http://localhost:3150'
const COOKIE = process.env.DRILL_SESSION_COOKIE ?? ''

const run = await startDrill(target === 'anthropic' ? 'anthropic_529' : 'zoho_429')
await fetch(`${PROXY}/_control`, { method: 'POST', body: JSON.stringify({ target, minutes }) })
const t0 = Date.now()
let detected: number | null = null
let cleared: number | null = null
const observations: Array<{ at: string; what: string }> = []
while (Date.now() - t0 < (minutes + 20) * 60_000) {
  const h = (await fetch(`${OPS}/api/health`, { headers: COOKIE ? { cookie: COOKIE } : {} })
    .then((r) => r.json())
    .catch(() => null)) as {
    aiCircuit?: { state: string }
    zoho?: string
    activeStates?: string[]
  } | null
  const what = h
    ? `circuit ${h.aiCircuit?.state ?? '?'} · zoho ${h.zoho ?? '?'} · ${(h.activeStates ?? []).join(', ') || 'no states'}`
    : 'health unreachable'
  observations.push({ at: new Date().toISOString(), what })
  console.log(`${new Date().toISOString().slice(11, 19)}  ${what}`)
  const active = (h?.activeStates ?? []).length > 0
  if (active && detected === null) detected = Date.now()
  if (!active && detected !== null && Date.now() - t0 > minutes * 60_000) {
    cleared = Date.now()
    break
  }
  await new Promise((r) => setTimeout(r, 30_000))
}
await finishDrill(run, {
  outcome: detected !== null && cleared !== null ? 'passed' : 'partial',
  observations,
  timeToDetectSec: detected === null ? null : Math.round((detected - t0) / 1000),
  timeToRecoverSec: cleared === null ? null : Math.round((cleared - t0 - minutes * 60_000) / 1000),
})
