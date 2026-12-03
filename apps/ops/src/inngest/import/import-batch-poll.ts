import {
  checkBatch,
  handleEndedBatch,
  IMPORT_BATCH_ENDED,
  IMPORT_BATCH_SUBMITTED,
  openBatch,
} from '../../server/import/batches'
import { emitEvent } from '../emit'
import { defineOpsFunction } from '../define'

/**
 * ops.import.batch.poll (S20-T02a, ADR-08): one run per submitted batch. Sleeps five minutes between status checks
 * (no standing cron: nothing runs while no batch is open), up to a day; when the batch has ended, hands its results
 * to the stage that submitted it and tells ops.import.history to go on.
 */
const MAX_CHECKS = 300

export const importBatchPoll = defineOpsFunction(
  {
    id: 'ops.import.batch.poll',
    lane: 'bulk',
    perKey: { key: 'event.data.batchId', limit: 1 },
    retries: 3,
    idempotency: 'event.data.batchId',
    pause: 'exempt',
  },
  { event: IMPORT_BATCH_SUBMITTED },
  async ({ event, step }) => {
    const { jobId, batchId } = event.data as { jobId?: unknown; batchId?: unknown }
    if (typeof jobId !== 'string' || typeof batchId !== 'string') return { skipped: 'bad_event' }
    for (let n = 0; n < MAX_CHECKS; n += 1) {
      await step.sleep(`wait-${n}`, '5m')
      const state = await step.run(`check-${n}`, async () => {
        const b = await openBatch(jobId, batchId)
        if (!b) return 'gone' as const
        return checkBatch(b)
      })
      if (state === 'gone') return { skipped: 'not_open' }
      if (state === 'ended') {
        const out = await step.run('results', async () => {
          const b = await openBatch(jobId, batchId)
          return b ? handleEndedBatch(jobId, b) : { handled: 0 }
        })
        await step.run('tell', () =>
          emitEvent({ name: IMPORT_BATCH_ENDED, data: { jobId, batchId } })
        )
        return out
      }
    }
    return { stopped: 'timeout' }
  }
)
