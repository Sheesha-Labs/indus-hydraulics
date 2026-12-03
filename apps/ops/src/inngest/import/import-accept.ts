import type { $Enums } from '@indus/ops-db'
import '../../server/import/materialise'
import { acceptCandidates } from '../../server/import/candidates'
import { defineOpsFunction } from '../define'

/**
 * ops.import.accept (S20-T05): "Accept n Sure" on boards 118–120 for long lists. Sure candidates only, 500 a
 * transaction, a short breath between chunks. One accept at a time per job.
 */
export const IMPORT_ACCEPT_REQUESTED = 'ops/import.accept.requested' as const

export const importAccept = defineOpsFunction(
  {
    id: 'ops.import.accept',
    lane: 'bulk',
    perKey: { key: 'event.data.jobId', limit: 1 },
    retries: 2,
    pause: 'exempt',
  },
  { event: IMPORT_ACCEPT_REQUESTED },
  async ({ event, step }) => {
    const d = event.data as { jobId?: unknown; entity?: unknown; userId?: unknown }
    if (typeof d.jobId !== 'string' || typeof d.entity !== 'string' || typeof d.userId !== 'string')
      return { skipped: 'bad_event' }
    let accepted = 0
    for (let n = 0; n < 200; n += 1) {
      const r = await step.run(`chunk-${n}`, () =>
        acceptCandidates({
          jobId: d.jobId as string,
          entity: d.entity as $Enums.ImportEntity,
          userId: d.userId as string,
        })
      )
      accepted += r.accepted
      if (!r.more) break
      await step.sleep(`breathe-${n}`, '2s')
    }
    return { accepted }
  }
)
