import { detectExceptions } from '../../server/orders/exceptions/detect'
import { defineOpsFunction } from '../define'

/**
 * ops.exceptions.detect (S28, boards 197 and 199): working-day mornings, delivery remarks not claimed yet ask
 * claim_draft (Draft and ask) and supplier POs silent past their ready date after three chasers open a supplier
 * issue. Never emails anyone. House lane; skipped while paused.
 */
export const exceptionsDetect = defineOpsFunction(
  { id: 'ops.exceptions.detect', lane: 'house', retries: 2, pause: 'skip' },
  { cron: 'TZ=Asia/Dubai 45 8 * * 1-5' },
  async ({ step }) => step.run('detect', () => detectExceptions())
)
