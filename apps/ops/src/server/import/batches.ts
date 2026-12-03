import 'server-only'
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

export function customId(jobId: string, stage: StageKey, sourceKey: string): string {
  // Anthropic custom ids are at most 64 characters of [a-zA-Z0-9_-]: the source key is hashed down when long.
  const raw = `${jobId.replace(/-/g, '')}_${stage}_${sourceKey}`.replace(/[^A-Za-z0-9_-]/g, '-')
  return raw.length <= 64 ? raw : raw.slice(0, 64)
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
