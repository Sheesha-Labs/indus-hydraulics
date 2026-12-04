/**
 * S36-T05: start and finish a drill_run row (outside production). The other drill scripts call these; run on its
 * own to record a manual drill: tsx record-drill.ts <drill> <outcome> "<notes>".
 */
import { PrismaClient } from '@indus/ops-db'
import { assertNonProduction } from './assert-non-production'

assertNonProduction()
const client = () => new PrismaClient({ datasourceUrl: process.env.DATABASE_URL })

export async function startDrill(drill: string): Promise<{ id: string; startedAt: Date }> {
  const db = client()
  const r = await db.drillRun.create({
    data: { drill, environment: 'local', startedAt: new Date() },
    select: { id: true, startedAt: true },
  })
  await db.$disconnect()
  return r
}

export async function finishDrill(
  run: { id: string },
  r: {
    outcome: 'passed' | 'failed' | 'partial'
    observations: Array<{ at: string; what: string }>
    timeToDetectSec: number | null
    timeToRecoverSec: number | null
    notes?: string
  }
): Promise<void> {
  const db = client()
  await db.drillRun.update({
    where: { id: run.id },
    data: {
      finishedAt: new Date(),
      outcome: r.outcome,
      observations: r.observations,
      timeToDetectSec: r.timeToDetectSec,
      timeToRecoverSec: r.timeToRecoverSec,
      notes: r.notes ?? null,
    },
  })
  await db.$disconnect()
}

if (import.meta.main) {
  const [drill, outcome, notes] = process.argv.slice(2)
  const run = await startDrill(drill ?? '')
  await finishDrill(run, {
    outcome: (outcome as 'passed' | 'failed' | 'partial') ?? 'partial',
    observations: [],
    timeToDetectSec: null,
    timeToRecoverSec: null,
    ...(notes ? { notes } : {}),
  })
  console.log(`recorded ${drill} ${outcome}`)
}
