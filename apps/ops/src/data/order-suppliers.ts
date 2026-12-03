import 'server-only'
import { SUPPLIER_PO_WORD, type SupplierPoStatus } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { poDocument, poInputs, type PoDoc } from '../server/orders/supplier-po-flow'

/**
 * Board 70 · Supplier purchase orders (S24-T04): the order's POs, one in view with its document, its checks, its #28
 * card and whether it waits for the client's advance.
 */
export interface OrderPosView {
  orderRef: string
  enquiryId: string
  advanceReceived: boolean
  pos: Array<{ id: string; label: string; status: string; word: string }>
  current: {
    id: string
    status: string
    number: string | null
    held: boolean
    doc: PoDoc
    checks: Awaited<ReturnType<typeof poInputs>>['checks']
    card: { state: string } | null
    sentAt: string | null
    ackBy: string | null
  } | null
}

export async function getOrderPos(ref: string, poId: string | null): Promise<OrderPosView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      ref: true,
      enquiryId: true,
      advanceReceivedAt: true,
      advanceAmount: true,
      supplierPos: {
        where: { status: { not: 'cancelled' } },
        orderBy: { createdAt: 'asc' },
        select: { id: true, status: true, currency: true, total: true, supplier: { select: { name: true } } },
      },
    },
  })
  if (!o) return null
  const pos = o.supplierPos.map((p) => ({
    id: p.id,
    label: `${p.supplier.name.split(/\s+/).slice(0, 2).join(' ')} · ${p.currency} ${Number(p.total).toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
    status: p.status,
    word: SUPPLIER_PO_WORD[p.status as SupplierPoStatus],
  }))
  const pick = pos.find((p) => p.id === poId) ?? pos[0]
  if (!pick)
    return { orderRef: o.ref, enquiryId: o.enquiryId, advanceReceived: !!o.advanceReceivedAt, pos, current: null }
  const [po, inputs, card] = await Promise.all([
    opsDb.supplierPo.findUniqueOrThrow({
      where: { id: pick.id },
      select: { number: true, status: true, sentAt: true, ackRequestedBy: true },
    }),
    poInputs(pick.id),
    opsDb.assistantAction.findFirst({
      where: { actionKey: 'supplier_pos', subjectType: 'supplier_po', subjectId: pick.id },
      orderBy: { createdAt: 'desc' },
      select: { state: true },
    }),
  ])
  const doc = await poDocument(pick.id, po.number ? { number: po.number } : {})
  return {
    orderRef: o.ref,
    enquiryId: o.enquiryId,
    advanceReceived: !!o.advanceReceivedAt || !o.advanceAmount,
    pos,
    current: {
      id: pick.id,
      status: po.status,
      number: po.number,
      held: inputs.held,
      doc,
      checks: inputs.checks,
      card,
      sentAt: po.sentAt?.toISOString().slice(0, 10) ?? null,
      ackBy: po.ackRequestedBy?.toISOString().slice(0, 10) ?? null,
    },
  }
}
