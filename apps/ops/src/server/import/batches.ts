import 'server-only'
import { createHash } from 'node:crypto'
import { opsDb, type Prisma } from '@indus/ops-db'
import type { StageKey } from '@indus/ops-core'

/**
 * Message Batches for the import (S20-T02a, ADR-08: half price). A stage that submits a batch records it on the
 * job (counters.batches) and returns `waitForBatch`; ops.import.batch.poll waits for it to end (sleeping five
 * minutes between checks, so nothing polls while no batch is open), then hands the results to the stage's result
 * handler, which writes candidates and settles the cost. custom_id is `<jobId>:<stage>:<sourceKey>`.
 */
export const IMPORT_BATCH_SUBMITTED = 'ops/import.batch.submitted' as const
export const IMPORT_BATCH_ENDED = 'ops/import.batch.ended' as const

export interface OpenBatch {
  batchId: string
  stage: StageKey
  reservationId: string
  promptVersion: string
  submittedAt: string
  /** What the results are about (e.g. 'classify', 'company', 'enquiry'). */
  task: string
}

export type BatchCheck = (batch: OpenBatch) => Promise<'in_progress' | 'ended'>
export type BatchResultHandler = (jobId: string, batch: OpenBatch) => Promise<{ handled: number }>

const resultHandlers = new Map<string, BatchResultHandler>()
let checker: BatchCheck | null = null

export function registerBatchResultHandler(task: string, fn: BatchResultHandler): void {
  resultHandlers.set(task, fn)
}
export function registerBatchCheck(fn: BatchCheck): void {
  checker = fn
}

/** Two letters per stage keep a custom id short; the id must never lose the source key it stands for. */
const STAGE_CODE: Record<StageKey, string> = {
  reading_mail: 'rm',
  finding_companies: 'fc',
  finding_enquiries: 'fe',
  reading_attachments: 'ra',
  matching_zoho: 'mz',
  ready_to_review: 'rr',
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The hashed form of a source key that is not a UUID (a company's `co-<domain>`): 40 hex characters. */
export function sourceKeyHash(sourceKey: string): string {
  return createHash('sha256').update(sourceKey).digest('hex').slice(0, 40)
}

/**
 * A Message Batch custom id (at most 64 characters of [a-zA-Z0-9_-]) that keeps its source key: `<stage>_u<uuid
 * hex>` for a thread id, which decodes back exactly, else `<stage>_h<sha256>`, which a result handler matches
 * against the keys it holds. The batch is recorded on its job, so the job id is not in the custom id. (Until
 * 2026-12-06 the id was `<jobId>_<stage>_<key>` cut to 64 characters: the cut fell inside the thread id, so no
 * result could be matched back and the handler threw.)
 */
export function customId(stage: StageKey, sourceKey: string): string {
  const code = STAGE_CODE[stage]
  return UUID.test(sourceKey)
    ? `${code}_u${sourceKey.replace(/-/g, '').toLowerCase()}`
    : `${code}_h${sourceKeyHash(sourceKey)}`
}

/** The thread id a custom id carries, or null when it carries a hash or is not one of ours. */
export function threadIdOfCustomId(id: string): string | null {
  const m = /^[a-z]{2}_u([0-9a-f]{32})$/.exec(id)
  if (!m) return null
  const h = m[1]!
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** The hash a custom id carries, or null. */
export function hashOfCustomId(id: string): string | null {
  return /^[a-z]{2}_h([0-9a-f]{40})$/.exec(id)?.[1] ?? null
}

export async function recordOpenBatch(jobId: string, batch: OpenBatch): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    const job = await tx.importJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { counters: true },
    })
    const c = (job.counters as { batches?: OpenBatch[] } & Record<string, unknown>) ?? {}
    const batches = [...(c.batches ?? []).filter((b) => b.batchId !== batch.batchId), batch]
    await tx.importJob.update({
      where: { id: jobId },
      data: { counters: { ...c, batches } as unknown as Prisma.InputJsonValue },
    })
  })
}

export async function openBatch(jobId: string, batchId: string): Promise<OpenBatch | null> {
  const job = await opsDb.importJob.findUnique({ where: { id: jobId }, select: { counters: true } })
  return (
    ((job?.counters as { batches?: OpenBatch[] } | null)?.batches ?? []).find(
      (b) => b.batchId === batchId
    ) ?? null
  )
}

export async function checkBatch(batch: OpenBatch): Promise<'in_progress' | 'ended'> {
  if (!checker) throw new Error('no batch checker registered')
  return checker(batch)
}

/** Hand an ended batch to its stage, then drop it from the open list. */
export async function handleEndedBatch(
  jobId: string,
  batch: OpenBatch
): Promise<{ handled: number }> {
  const fn = resultHandlers.get(batch.task)
  if (!fn) throw new Error(`no result handler for ${batch.task}`)
  const out = await fn(jobId, batch)
  await opsDb.$transaction(async (tx) => {
    const job = await tx.importJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { counters: true },
    })
    const c = (job.counters as { batches?: OpenBatch[] } & Record<string, unknown>) ?? {}
    await tx.importJob.update({
      where: { id: jobId },
      data: {
        counters: {
          ...c,
          batches: (c.batches ?? []).filter((b) => b.batchId !== batch.batchId),
        } as unknown as Prisma.InputJsonValue,
      },
    })
  })
  return out
}
