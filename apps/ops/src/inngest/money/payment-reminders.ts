import { markOverdue, requestDuePaymentReminders } from '../../server/money/invoice-lifecycle'
import { defineOpsFunction } from '../define'

/**
 * ops.reminders.payments (#31, S27-T03, board 203): working-day mornings, unpaid tax invoices past due become overdue
 * and each client's credit hold is evaluated; then every due payment reminder step of an unpaid, undisputed invoice
 * asks #31 (Draft and ask), and the call step makes one task for the Owner. House lane; skipped while paused.
 */
export const paymentReminders = defineOpsFunction(
  { id: 'ops.reminders.payments', lane: 'house', retries: 2, pause: 'skip' },
  { cron: 'TZ=Asia/Dubai 0 9 * * 1-5' },
  async ({ step }) => {
    const overdue = await step.run('overdue', () => markOverdue())
    const asked = await step.run('reminders', () => requestDuePaymentReminders())
    return { ...overdue, asked }
  }
)
