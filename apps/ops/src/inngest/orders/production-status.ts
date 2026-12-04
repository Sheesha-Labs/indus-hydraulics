import { requestStatusAsks } from '../../server/orders/production'
import { defineOpsFunction } from '../define'

/**
 * ops.production.status (S25-T01, board 41): Tuesday mornings, each supplier PO in production with no news in 7 days
 * gets the weekly status ask (#29), once per ISO week. House lane; skipped while paused.
 */
export const productionStatus = defineOpsFunction(
  { id: 'ops.production.status', lane: 'house', retries: 2, pause: 'skip' },
  { cron: 'TZ=Asia/Dubai 0 9 * * 2' },
  async ({ step }) => step.run('status-asks', () => requestStatusAsks())
)
