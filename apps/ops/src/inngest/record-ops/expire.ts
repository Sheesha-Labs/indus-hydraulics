import { expireOperations } from '../../server/record-ops/operations'
import { defineOpsFunction } from '../define'

/**
 * ops.record_operation.expire (S31-T04): every 15 minutes, link, move and merge operations past their undo window
 * become expired, and snapshots older than 30 days are stripped (ids kept). House lane, one run at a time.
 */
export const recordOperationExpire = defineOpsFunction(
  {
    id: 'ops.record_operation.expire',
    lane: 'house',
    retries: 1,
    pause: 'exempt',
    perKey: { key: '"record-op-expire"', limit: 1 },
  },
  { cron: 'TZ=Asia/Dubai */15 * * * *' },
  async ({ step }) => step.run('expire', () => expireOperations())
)
