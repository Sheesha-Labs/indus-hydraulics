import { sweepUnusedRefs } from '../../server/sourcing/groups'
import { defineOpsFunction } from '../define'

/**
 * ops.rfq.ref.sweep (S12-T02, ADR-15): nightly at 02:50 Dubai, releases IH-RFQ refs that were reserved and never
 * sent (30 days old, or on an enquiry that ended), each recorded in issued_number with its reason. House lane;
 * skipped while paused (it runs again the next night).
 */
export const rfqRefSweep = defineOpsFunction(
  { id: 'ops.rfq.ref.sweep', lane: 'house', retries: 2, pause: 'skip' },
  { cron: 'TZ=Asia/Dubai 50 2 * * *' },
  async ({ step }) => step.run('release-unused', async () => sweepUnusedRefs())
)
