import { IdentifierInQueryError } from '@indus/ops-ai'
import { opsDb } from '@indus/ops-db'
import { raiseNotification } from '../../server/notify/raise'
import {
  cacheSweep,
  finishRun,
  RESEARCH_REQUESTED,
  runCapReached,
  runOneSweep,
  verifyCandidate,
  type SweepOutcome,
} from '../../server/sourcing/research'
import { defineOpsFunction } from '../define'

/** The notification kind for a run stopped by the identifier check (a NotificationEvent, not an Inngest event). */
const IDENTIFIER_NOTICE = 'action_failed' as const

/**
 * ops.research.run (S13-T02, boards 123 and 127): works through the run's queued sweeps, regions in order (UAE for
 * every group, then GCC …), each sweep a step of its own; then verifies each new candidate in its own step (Ops
 * fetches the supplier's pages), caches the sweep, and finishes the run with a notification.
 *
 * Before each sweep it checks the stop flag and the cap. Lane: bulk (one at a time across Ops, so research never
 * takes a live-mail slot; ADR-04 lanes replace the plan's "global 2"), one run per enquiry. A query that names the
 * client fails the run and tells the Owner.
 */
export const researchRun = defineOpsFunction(
  {
    id: 'ops.research.run',
    lane: 'bulk',
    perKey: { key: 'event.data.enquiryId', limit: 1 },
    retries: 1,
    pause: 'wait',
  },
  { event: RESEARCH_REQUESTED },
  async ({ event, step }) => {
    const { runId } = event.data as { runId: string; enquiryId: string }

    const queued = await step.run('load', async () => {
      const run = await opsDb.researchRun.findUniqueOrThrow({
        where: { id: runId },
        select: {
          regionsOrder: true,
          sweeps: {
            where: { status: 'queued' },
            select: { id: true, region: true, tradeGroup: { select: { position: true } } },
          },
        },
      })
      return run.sweeps
        .sort(
          (a, b) =>
            run.regionsOrder.indexOf(a.region) - run.regionsOrder.indexOf(b.region) ||
            a.tradeGroup.position - b.tradeGroup.position
        )
        .map((s) => s.id)
    })

    for (const sweepId of queued) {
      const gate = await step.run(`gate-${sweepId}`, async () => {
        const r = await opsDb.researchRun.findUniqueOrThrow({
          where: { id: runId },
          select: { stopRequestedAt: true },
        })
        return { stop: !!r.stopRequestedAt, cap: await runCapReached(runId) }
      })
      if (gate.stop || gate.cap) break

      const out = await step.run(
        `sweep-${sweepId}`,
        async (): Promise<SweepOutcome | { identifierHit: true }> => {
          try {
            return await runOneSweep(sweepId)
          } catch (e) {
            if (e instanceof IdentifierInQueryError) return { identifierHit: true }
            throw e
          }
        }
      )

      if ('identifierHit' in out) {
        await step.run('identifier-hit', async () => {
          const run = await opsDb.researchRun.update({
            where: { id: runId },
            data: {
              status: 'failed',
              endedAt: new Date(),
              stoppedReason: 'A search named the client',
            },
            select: { enquiryId: true, enquiry: { select: { ref: true } } },
          })
          await opsDb.researchSweep.updateMany({
            where: { runId, status: 'queued' },
            data: { status: 'stopped' },
          })
          await raiseNotification({
            event: IDENTIFIER_NOTICE,
            severity: 'critical',
            title: `Research stopped on ${run.enquiry.ref}: a search named the client`,
            body: 'No further searches ran. The query is in the identifier-check log.',
            dedupeKey: `research:${runId}:identifier`,
            actionUrl: `/enquiries/${run.enquiry.ref}/suppliers/research/${runId}`,
            subjectType: 'research_run',
            subjectId: runId,
            enquiryId: run.enquiryId,
          })
        })
        return { runId, status: 'failed' as const }
      }

      for (const candidateId of out.candidateIds)
        await step.run(`verify-${candidateId}`, () => verifyCandidate(candidateId))
      await step.run(`cache-${sweepId}`, () => cacheSweep(sweepId))
    }

    const done = await step.run('finish', () => finishRun(runId))
    return { runId, status: done.status }
  }
)
