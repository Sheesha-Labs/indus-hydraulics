import { dueAdvanceReminders, planAdvanceSteps } from '../../server/orders/advance'
import { releaseHeldPos } from '../../server/orders/supplier-po-flow'
import { defineOpsFunction } from '../define'

/**
 * ops.reminders.advance (S24-T03, board 40): weekday mornings, each due advance reminder on an unpaid proforma asks
 * #27 (Draft and ask); `ops/order.advance.requested` (the OA and PI left) plans the steps; `ops/order.advance.received`
 * (the advance matched at or above the release percentage) releases the order's held supplier POs. House lane, one
 * at a time; skipped while paused (nothing it does is urgent).
 */
export const remindersAdvance = defineOpsFunction(
  { id: 'ops.reminders.advance', lane: 'house', retries: 2, pause: 'skip' },
  [
    { cron: 'TZ=Asia/Dubai 0 9 * * 1-5' },
    { event: 'ops/order.advance.requested' },
    { event: 'ops/order.advance.received' },
  ],
  async ({ event, step }) => {
    const d = (event?.data ?? {}) as { orderId?: string; sentAt?: string }
    if (event?.name === 'ops/order.advance.requested' && d.orderId)
      return step.run('plan', () =>
        planAdvanceSteps(d.orderId!, d.sentAt ? new Date(d.sentAt) : new Date())
      )
    if (event?.name === 'ops/order.advance.received' && d.orderId)
      return step.run('release', () => releaseHeldPos(d.orderId!))
    return step.run('due', () => dueAdvanceReminders())
  }
)
