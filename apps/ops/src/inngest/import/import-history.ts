import type { StageKey } from '@indus/ops-core'
import { IMPORT_BATCH_ENDED } from '../../server/import/batches'
import { IMPORT_PAUSED, IMPORT_REQUESTED } from '../../server/import/service'
import { finaliseImport } from '../../server/import/sources'
import { markReadyToReview, nextStage, runStagePage } from '../../server/import/stages'
import { defineOpsFunction } from '../define'

/**
 * ops.import.history (S20-T02a, ADR-08, ADR-04): walks a job's stages in order, one page a step. The cursor, the
 * counts and a progress sample are written inside each page's step, so a pause (cancelOn ops/import.paused) loses
 * at most that page and a resume (a new ops/import.requested) continues where it stopped. A busy pooler waits five
 * minutes; a submitted Message Batch waits for ops.import.batch.poll to say it ended. Bulk lane, one run per job;
 * a run hands over to a fresh one every PAGES_PER_RUN pages; never emails anyone.
 */
/**
 * Pages handled by one run before it hands over to a fresh run (a new ops/import.requested, the same event a resume
 * sends). A page is up to three steps (next, page, and a sleep or wait) and Inngest stops a run at 1,000 steps, so
 * a long import used to end at "page_limit" part-way. 300 pages keeps a run near 900 steps.
 */
const PAGES_PER_RUN = 300

export const importHistory = defineOpsFunction(
  {
    id: 'ops.import.history',
    lane: 'bulk',
    perKey: { key: 'event.data.jobId', limit: 1 },
    retries: 5,
    cancelOn: [{ event: IMPORT_PAUSED, match: 'data.jobId' }],
    pause: 'exempt',
  },
  { event: IMPORT_REQUESTED },
  async ({ event, step }) => {
    const jobId = (event.data as { jobId?: unknown }).jobId
    if (typeof jobId !== 'string') return { skipped: 'bad_event' }
    for (let n = 0; n < PAGES_PER_RUN; n += 1) {
      const key = (await step.run(`next-${n}`, () => nextStage(jobId))) as StageKey | null
      if (!key) {
        await step.run('finalise', () => finaliseImport(jobId))
        await step.run('ready', () => markReadyToReview(jobId))
        return { ready: true, pages: n }
      }
      const out = await step.run(`page-${n}-${key}`, () => runStagePage(jobId, key))
      if (out.kind === 'paused' || out.kind === 'blocked' || out.kind === 'no_handler')
        return { stopped: out.kind, at: key }
      if (out.kind === 'busy') {
        await step.sleep(`pooler-${n}`, '5m')
        continue
      }
      if (out.waitMs) {
        await step.sleep(`wait-${n}`, `${Math.max(60, Math.round(out.waitMs / 1000))}s`)
        continue
      }
      if (out.waitForBatch) {
        const ended = await step.waitForEvent(`batch-${n}`, {
          event: IMPORT_BATCH_ENDED,
          timeout: '26h',
          if: `async.data.jobId == "${jobId}" && async.data.batchId == "${out.waitForBatch}"`,
        })
        if (!ended) return { stopped: 'batch_timeout', at: key }
      }
    }
    // Continue in a fresh run: the cursor is stored, so it carries on with the next page.
    await step.sendEvent('continue', { name: IMPORT_REQUESTED, data: { jobId } })
    return { continued: true, pages: PAGES_PER_RUN }
  }
)
