import 'server-only'
import { opsDb } from '@indus/ops-db'
import { orderDocument, orderTerms, type OrderDoc, type TermRow } from '../server/orders/documents'

/**
 * Board 38 · Confirmation (S24-T02): the OA (or the PI) as it will print, the #26 card's state, the terms on the
 * order and the acknowledgement once sent.
 */
export interface ConfirmationView {
  orderId: string
  orderRef: string
  enquiryId: string
  stage: string
  hasAdvance: boolean
  doc: OrderDoc
  terms: TermRow[]
  card: { id: string; ref: string; state: string } | null
  sent: { at: string; to: string[] } | null
}

export async function getConfirmation(ref: string, show: 'oa' | 'pi'): Promise<ConfirmationView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: { id: true, ref: true, enquiryId: true, stage: true, advancePct: true, advanceAmount: true },
  })
  if (!o) return null
  const hasAdvance = (o.advancePct ? Number(o.advancePct) : 0) > 0
  const issued = await opsDb.document.findFirst({
    where: {
      orderId: o.id,
      kind: show === 'pi' ? 'proforma_invoice' : 'order_acknowledgement',
      status: { in: ['approved', 'sent'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { number: true },
  })
  const [doc, terms, card, sent] = await Promise.all([
    orderDocument(o.id, show === 'pi' && hasAdvance ? 'pi' : 'oa', issued?.number ? { number: issued.number } : {}),
    orderTerms(o.id),
    opsDb.assistantAction.findFirst({
      where: { actionKey: 'order_ack_proforma', subjectType: 'order', subjectId: o.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, ref: true, state: true },
    }),
    opsDb.outboundEmail.findFirst({
      where: { subjectType: 'order', subjectId: o.id, kind: 'order_acknowledgement', status: 'sent' },
      orderBy: { sentAt: 'desc' },
      select: { sentAt: true, toAddresses: true },
    }),
  ])
  return {
    orderId: o.id,
    orderRef: o.ref,
    enquiryId: o.enquiryId,
    stage: o.stage,
    hasAdvance,
    doc,
    terms,
    card,
    sent: sent?.sentAt ? { at: sent.sentAt.toISOString().slice(0, 10), to: sent.toAddresses } : null,
  }
}
