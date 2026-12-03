import { notifyPoReceived } from '../../server/orders/po-check/notify'
import { defineOpsFunction } from '../define'

/**
 * ops.po.received (S22-T03): a PO check opened by #24 tells everyone once ("PO received"). House lane; reads one
 * row, raises one notification. Exempt from pause: it only reports.
 */
export const poReceived = defineOpsFunction(
  { id: 'ops.po.received', lane: 'house', retries: 1, pause: 'exempt' },
  { event: 'ops/po.received' },
  async ({ event, step }) =>
    step.run('notify', () =>
      notifyPoReceived(String((event.data as { poCheckId?: unknown }).poCheckId ?? ''))
    )
)
