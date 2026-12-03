import { raiseChecklistReminders } from '../../server/orders/shipping-docs'
import { defineOpsFunction } from '../define'

/**
 * ops.shipping.checklist (#30, S26-T01, board 44): working-day mornings, every shipping document still missing on an
 * order in freight or shipped and past its date (collection for supplier documents, ETA for freight documents)
 * becomes one Today task for the person who chases it, once a day. Never emails anyone. House lane; skipped while
 * paused.
 */
export const shippingChecklist = defineOpsFunction(
  { id: 'ops.shipping.checklist', lane: 'house', retries: 2, pause: 'skip' },
  { cron: 'TZ=Asia/Dubai 30 8 * * 1-5' },
  async ({ step }) => step.run('reminders', () => raiseChecklistReminders())
)
