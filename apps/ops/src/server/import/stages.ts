import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import {
  addSample,
  overallPercent,
  stagePlan,
  type ImportSourceKey,
  type ProgressSample,
  type StageKey,
} from '@indus/ops-core'
import { bumpCounters, recordCounterKey } from '../assistant/live-counter'
import { poolerReading } from './pooler-guard'
import type { StageHandler, StageJob, StagePageResult } from './types'

/**
 * The stage walk (S20-T02a, board 117). ops.import.history calls `runStagePage` once per step: it loads the job and
 * stage, stops when the job is paused, waits when the pooler is busy, hands the stored cursor to the stage's
 * handler (registered by the sources, T02b), and persists the new cursor, counts, counters and a progress sample
 * BEFORE returning. A pause therefore loses at most the page in flight, and resume reads nothing twice.
 */
const handlers = new Map<StageKey, StageHandler>()

export function registerStageHandler(key: StageKey, handler: StageHandler): void {
  handlers.set(key, handler)
}

export function stageHandler(key: StageKey): StageHandler | undefined {
  return handlers.get(key)
}

/** The live-counter key board 117 and Today follow for a job. */
export function importLiveKey(jobId: string) {
  return recordCounterKey(`import:${jobId}`)
}

/** Writes the job's stage rows from its plan (idempotent: an existing row keeps its cursor and counts). */
export async function writeStages(
  tx: Pick<Prisma.TransactionClient, 'importStage'>,
  jobId: string,
  sources: readonly ImportSourceKey[],
  kind: 'full' | 'incremental' | 'legacy_delta'
): Promise<number> {
  const plan = stagePlan(sources, kind)
  for (const s of plan)
    await tx.importStage.upsert({
      where: { jobId_key: { jobId, key: s.key } },
      create: { jobId, key: s.key, label: s.label, position: s.position },
      update: { position: s.position, label: s.label },
    })
  return plan.length
}

export type PageOutcome =
  | { kind: 'paused' }
  | { kind: 'busy'; opsApp: number; total: number }
  | { kind: 'page'; finished: boolean; waitForBatch?: string; waitMs?: number }
  | { kind: 'blocked'; reason: 'zoho' | 'mailbox' }
  | { kind: 'no_handler' }

type Counters = Record<string, unknown> & { samples?: ProgressSample[] }

function addCounters(base: Counters, add: Record<string, number> | undefined): Counters {
  if (!add) return base
  const next: Counters = { ...base }
  for (const [k, v] of Object.entries(add))
    next[k] = (typeof next[k] === 'number' ? (next[k] as number) : 0) + v
  return next
}

export async function runStagePage(
  jobId: string,
  key: StageKey,
  deps: { pooler?: typeof poolerReading; now?: () => number } = {}
): Promise<PageOutcome> {
  const job = await opsDb.importJob.findUniqueOrThrow({
    where: { id: jobId },
    select: {
      id: true,
      kind: true,
      status: true,
      sources: true,
      monthsBack: true,
      exclusions: true,
      parentJobId: true,
      startedAt: true,
      startedById: true,
    },
  })
  if (job.status !== 'running') return { kind: 'paused' }
  const reading = await (deps.pooler ?? poolerReading)()
  if (reading.busy) return { kind: 'busy', opsApp: reading.opsApp, total: reading.total }
  const handler = handlers.get(key)
  if (!handler) return { kind: 'no_handler' }
  const stage = await opsDb.importStage.findUniqueOrThrow({
    where: { jobId_key: { jobId, key } },
    select: { id: true, done: true, total: true, cursor: true, status: true, startedAt: true },
  })
  if (stage.status === 'done' || stage.status === 'skipped') return { kind: 'page', finished: true }

  const result: StagePageResult = await handler({
    job: job as StageJob,
    stage: { key, done: stage.done, total: stage.total },
    cursor: (stage.cursor as Record<string, unknown> | null) ?? null,
  })

  const now = deps.now?.() ?? Date.now()
  if (result.blocked) {
    await opsDb.importStage.update({
      where: { id: stage.id },
      data: { status: 'paused', cursor: (result.cursor ?? stage.cursor) as Prisma.InputJsonValue },
    })
    return { kind: 'blocked', reason: result.blocked }
  }
  await opsDb.$transaction(async (tx) => {
    await tx.importStage.update({
      where: { id: stage.id },
      data: {
        status: result.finished && !result.waitForBatch ? 'done' : 'running',
        done: result.done,
        total: result.total,
        cursor: (result.cursor ?? null) as Prisma.InputJsonValue,
        ...(stage.startedAt ? {} : { startedAt: new Date(now) }),
        ...(result.finished && !result.waitForBatch ? { finishedAt: new Date(now) } : {}),
      },
    })
    const fresh = await tx.importJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { counters: true },
    })
    const stages = await tx.importStage.findMany({
      where: { jobId },
      select: { key: true, status: true, done: true, total: true },
    })
    const pct = overallPercent(stages.map((s) => ({ ...s, key: s.key as StageKey })))
    const counters = addCounters((fresh.counters as Counters | null) ?? {}, result.counters)
    counters.samples = addSample(counters.samples ?? [], { at: now, pct })
    counters.percent = pct
    await tx.importJob.update({
      where: { id: jobId },
      data: { counters: counters as Prisma.InputJsonValue },
    })
  })
  // Board 117 and Today follow the job through one live key.
  await bumpCounters([importLiveKey(jobId)])
  return {
    kind: 'page',
    finished: result.finished,
    ...(result.waitForBatch ? { waitForBatch: result.waitForBatch } : {}),
    ...(result.waitMs ? { waitMs: result.waitMs } : {}),
  }
}

/** The next stage to run, in plan order, or null when every stage is done or skipped. */
export async function nextStage(jobId: string): Promise<StageKey | null> {
  const s = await opsDb.importStage.findFirst({
    where: { jobId, status: { notIn: ['done', 'skipped'] }, key: { not: 'ready_to_review' } },
    orderBy: { position: 'asc' },
    select: { key: true },
  })
  return (s?.key as StageKey | undefined) ?? null
}

/** Every reading stage is done: the review step opens. */
export async function markReadyToReview(jobId: string): Promise<void> {
  const now = new Date()
  await opsDb.$transaction(async (tx) => {
    await tx.importStage.updateMany({
      where: { jobId, key: 'ready_to_review' },
      data: { status: 'done', finishedAt: now, startedAt: now },
    })
    const job = await tx.importJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { counters: true, status: true },
    })
    if (job.status !== 'running') return
    const counters = { ...((job.counters as Counters | null) ?? {}) }
    counters.percent = 100
    counters.samples = addSample(counters.samples ?? [], { at: now.getTime(), pct: 100 })
    await tx.importJob.update({
      where: { id: jobId },
      data: { status: 'reviewing', finishedAt: now, counters: counters as Prisma.InputJsonValue },
    })
  })
}
