import 'server-only'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { requestAction } from '../assistant/request'

/** Ask #26 again for an order (after a term change, or when the first card was rejected). */
export async function requestOrderAck(orderId: string, requestedById: string): Promise<void> {
  const o = await opsDb.order.findUnique({
    where: { id: orderId },
    select: { enquiryId: true, version: true, stage: true },
  })
  if (!o) throw new SafeError('That order was not found.')
  if (o.stage !== 'confirmed') throw new SafeError('The acknowledgement has already been sent.')
  await requestAction({
    actionKey: 'order_ack_proforma',
    subjectType: 'order',
    subjectId: orderId,
    enquiryId: o.enquiryId,
    trigger: 'person',
    origin: 'live',
    sourceVersion: `ack:v${o.version}:${Date.now()}`,
    requestedById,
  })
}
