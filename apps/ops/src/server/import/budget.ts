import 'server-only'
import type { AiCallRecord, AiLedger, Price, ReserveInput } from '@indus/ops-ai'
import { opsDb, Prisma } from '@indus/ops-db'
import { aiLedger } from '../assistant/ai-ledger'
import { raiseNotification } from '../notify/raise'

/**
 * The history import's one-time AI budget (S20-T02a, ADR-08). Kept on the job (decision: budgetUsd, costUsd and
 * reservedUsd on import_job rather than a second ai_budget bucket, whose month key and reserve function belong to
 * the monthly budget). Each Batches submit reserves its estimate first; a reservation that would pass the budget
 * pauses the job ("History import paused: one-time budget reached") and sends nothing. Results settle the actual
 * cost. Every call is an ai_call row with importJobId. The monthly ai_budget is never touched.
 */
export async function reserveImportBudget(jobId: string, estUsd: string): Promise<boolean> {
  const r = await opsDb.$executeRaw`
    UPDATE ops.import_job
    SET "reservedUsd" = "reservedUsd" + ${new Prisma.Decimal(estUsd)}
    WHERE id = ${jobId}::uuid AND "costUsd" + "reservedUsd" + ${new Prisma.Decimal(estUsd)} <= "budgetUsd"`
  if (r === 1) return true
  await pauseForBudget(jobId)
  return false
}

export async function settleImportBudget(
  jobId: string,
  reservedUsd: string,
  actualUsd: string
): Promise<void> {
  await opsDb.$executeRaw`
    UPDATE ops.import_job
    SET "reservedUsd" = GREATEST(0, "reservedUsd" - ${new Prisma.Decimal(reservedUsd)}),
        "costUsd" = "costUsd" + ${new Prisma.Decimal(actualUsd)}
    WHERE id = ${jobId}::uuid`
}

export async function pauseForBudget(jobId: string): Promise<void> {
  const r = await opsDb.importJob.updateMany({
    where: { id: jobId, status: 'running' },
    data: { status: 'paused', pausedAt: new Date(), pausedReason: 'budget' },
  })
  if (r.count)
    await raiseNotification({
      event: 'budget_threshold',
      severity: 'warning',
      title: 'History import paused: one-time budget reached',
      body: 'Raise the budget in Settings › Data, or stop here and review what was found.',
      dedupeKey: `import-budget:${jobId}`,
      actionUrl: `/history-import/${jobId}`,
      subjectType: 'import_job',
      subjectId: jobId,
    })
}

/**
 * The ledger Batches uses for an import job: reservations against the job, ai_call rows tagged with the job.
 * A reservation id encodes the job and the amount so settle needs no table of its own.
 */
export function importLedger(jobId: string): AiLedger {
  return {
    prices: (model: string, at: Date): Promise<Price> => aiLedger.prices(model, at),
    async reserve(input: ReserveInput): Promise<string | null> {
      return (await reserveImportBudget(jobId, input.estUsd))
        ? `import:${jobId}:${input.estUsd}`
        : null
    },
    async settle(reservationId: string, actualUsd: string): Promise<void> {
      const [, id, est] = reservationId.split(':')
      if (id !== jobId || !est) return
      await settleImportBudget(jobId, est, actualUsd)
    },
    async record(call: AiCallRecord): Promise<string> {
      const row = await opsDb.aiCall.create({
        data: {
          importJobId: jobId,
          enquiryId: null,
          purpose: call.purpose,
          model: call.model,
          promptVersion: call.promptVersion,
          inputTokens: call.inputTokens,
          outputTokens: call.outputTokens,
          cacheReadTokens: call.cacheReadTokens,
          cacheWriteTokens: call.cacheWriteTokens,
          cacheWrite1hTokens: call.cacheWrite1hTokens,
          webSearches: call.webSearches,
          costUsd: call.costUsd,
          latencyMs: call.latencyMs,
          ok: call.ok,
          error: call.error ?? null,
          stopReason: call.stopReason ?? null,
          effort: call.effort ?? null,
        },
        select: { id: true },
      })
      return row.id
    },
  }
}
