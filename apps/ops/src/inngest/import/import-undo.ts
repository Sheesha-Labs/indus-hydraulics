import type { $Enums } from '@indus/ops-db'
import { IMPORT_UNDO_REQUESTED } from '../../server/import/service'
import { finishUndo, UNDO_ORDER, undoStep } from '../../server/import/undo'
import { defineOpsFunction } from '../define'

/**
 * ops.import.undo (S20-T02a, ADR-11): removes an import's untouched records in dependency order, 500 a step with a
 * 2 s breath between, then marks the job undone and keeps the list of records it left. One undo at a time; never
 * calls Gmail or Zoho.
 */
export const importUndo = defineOpsFunction(
  {
    id: 'ops.import.undo',
    lane: 'bulk',
    perKey: { key: '"import-undo"', limit: 1 },
    retries: 3,
    idempotency: 'event.data.jobId',
    pause: 'exempt',
  },
  { event: IMPORT_UNDO_REQUESTED },
  async ({ event, step }) => {
    const jobId = (event.data as { jobId?: unknown }).jobId
    if (typeof jobId !== 'string') return { skipped: 'bad_event' }
    let removed = 0
    for (const type of UNDO_ORDER) {
      for (let n = 0; n < 1_000; n += 1) {
        const r = await step.run(`undo-${type}-${n}`, () =>
          undoStep(jobId, type as $Enums.RecordType)
        )
        removed += r.removed
        if (!r.more) break
        await step.sleep(`breathe-${type}-${n}`, '2s')
      }
    }
    const out = await step.run('finish', () => finishUndo(jobId))
    return { removed, kept: out.kept.length }
  }
)
