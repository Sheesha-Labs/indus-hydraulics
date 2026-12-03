import { sweepResolved } from '../../server/notify/resolve'
import { defineOpsFunction } from '../define'

/**
 * ops.notify.resolve.sweep (S30-T01, board 180): every 30 minutes through the working day, open notifications
 * older than 30 minutes in a family with a predicate (server/notify/resolvers.ts) are asked again, 500 keys a
 * run; a done one is closed for every user with reason 'sweep'. Catches a resolve call a domain service missed.
 * Never emails anyone. House lane, one run at a time; skipped while paused.
 */
export const notifyResolveSweep = defineOpsFunction(
  {
    id: 'ops.notify.resolve.sweep',
    lane: 'house',
    retries: 1,
    pause: 'skip',
    perKey: { key: '"notify-sweep"', limit: 1 },
  },
  { cron: 'TZ=Asia/Dubai */30 7-21 * * *' },
  async ({ step }) => step.run('sweep', () => sweepResolved())
)
