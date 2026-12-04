import 'server-only'
import { opsDb } from '@indus/ops-db'
import { orderDocument, type OrderDoc } from '../server/orders/documents'

/**
 * Board 40 · Advance payment (S24-T03): the proforma, the advance (requested, part-paid, received), the email
 * sequence, the payments allocated to it and whether the supplier POs are held.
 */
export interface AdvanceView {
  orderId: string
  orderRef: string
  stage: string
  hold: boolean
  pct: number
  amount: string | null
  currency: string
  received: string | null
  invoice: { id: string; number: string | null; status: string; paid: string; due: string } | null
  doc: OrderDoc | null
  steps: Array<{ step: string; dueOn: string; status: string }>
  payments: Array<{ amount: string; on: string; reference: string | null; manual: boolean }>
  heldPos: number
}

export async function getAdvance(ref: string): Promise<AdvanceView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      stage: true,
      currency: true,
      advancePct: true,
      advanceAmount: true,
      advanceReceivedAt: true,
      holdSupplierPosUntilAdvance: true,
      clientInvoices: {
        where: { kind: 'proforma_advance', status: { not: 'void' } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { id: true, number: true, status: true, amountPaid: true, amountDue: true },
      },
      supplierPos: { where: { status: 'approved', holdUntilClientAdvance: true }, select: { id: true } },
    },
  })
  if (!o) return null
  const pi = o.clientInvoices[0] ?? null
  const [steps, allocations, doc] = await Promise.all([
    pi
      ? opsDb.reminderStep.findMany({ where: { sequence: 'advance', subjectId: pi.id }, orderBy: { dueOn: 'asc' }, select: { step: true, dueOn: true, status: true } })
      : [],
    pi
      ? opsDb.paymentAllocation.findMany({
          where: { invoiceId: pi.id },
          select: { amount: true, payment: { select: { receivedAt: true, reference: true, manualById: true } } },
        })
      : [],
    pi?.number ? orderDocument(o.id, 'pi', { number: pi.number }) : (o.advancePct && Number(o.advancePct) > 0 ? orderDocument(o.id, 'pi') : null),
  ])
  const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return {
    orderId: o.id,
    orderRef: o.ref,
    stage: o.stage,
    hold: o.holdSupplierPosUntilAdvance,
    pct: o.advancePct ? Number(o.advancePct) : 0,
    amount: o.advanceAmount ? money(Number(o.advanceAmount)) : null,
    currency: o.currency,
    received: o.advanceReceivedAt?.toISOString().slice(0, 10) ?? null,
    invoice: pi
      ? { id: pi.id, number: pi.number, status: pi.status, paid: money(Number(pi.amountPaid)), due: money(Number(pi.amountDue)) }
      : null,
    doc,
    steps: steps.map((s) => ({ step: s.step, dueOn: s.dueOn.toISOString().slice(0, 10), status: s.status })),
    payments: allocations.map((a) => ({
      amount: money(Number(a.amount)),
      on: a.payment.receivedAt.toISOString().slice(0, 10),
      reference: a.payment.reference,
      manual: !!a.payment.manualById,
    })),
    heldPos: o.supplierPos.length,
  }
}
