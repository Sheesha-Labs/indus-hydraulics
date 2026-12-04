import 'server-only'
import { SUPPLIER_PAYMENT_MACHINE_WORD, type SupplierPaymentStatus } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/** Board 70 side panel (S27-T04): the payments of one supplier PO, each linking to board 204. */
export interface PoPaymentRow {
  id: string
  kind: string
  amount: string
  currency: string
  status: SupplierPaymentStatus
  word: string
  trigger: string
  triggerMet: boolean
}

export async function getPoPayments(poId: string): Promise<PoPaymentRow[]> {
  const rows = await opsDb.supplierPayment.findMany({
    where: { supplierPoId: poId, status: { not: 'cancelled' } },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      kind: true,
      amount: true,
      currency: true,
      status: true,
      trigger: true,
      triggerMetAt: true,
    },
  })
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    amount: r.amount.toFixed(2),
    currency: r.currency,
    status: r.status as SupplierPaymentStatus,
    word: SUPPLIER_PAYMENT_MACHINE_WORD[r.status as SupplierPaymentStatus],
    trigger: r.trigger.replace(/_/g, ' '),
    triggerMet: !!r.triggerMetAt || r.trigger === 'with_po',
  }))
}
