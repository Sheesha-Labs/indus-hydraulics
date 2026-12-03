import { watchSupplierValidity } from '../../server/quotation/validity'
import { defineOpsFunction } from '../define'

/**
 * ops.supplier.validity.watch (S23-T05, board 65): weekday mornings, sent quotations whose supplier prices lapse in
 * the watch window and before the client decides get one #23 card per supplier (Draft and ask). It never drafts
 * anything to a client. House lane; skipped while paused.
 */
export const validityWatch = defineOpsFunction(
  { id: 'ops.supplier.validity.watch', lane: 'house', retries: 2, pause: 'skip' },
  { cron: 'TZ=Asia/Dubai 0 9 * * 1-5' },
  async ({ step }) => step.run('watch', () => watchSupplierValidity())
)
