import 'server-only'
import { paymentPlan, triggerMetOn, type TriggerFacts } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { paymentGateOpen } from '../orders/matching'
import { preparePayment, refreshChecks, setTriggerMet, type PaymentActor } from './payments'

/**
 * #32 supplier payments, the prepare step (S27-T04, board 204; level Never: the Assistant prepares and checks, only
 * the Owner approves and a person records it paid — payments.ts is the only writer of those fields).
 *
 *   prepareDuePayments(poId)   once the S24 payment gate of a PO is open, every payment its terms plan (the advance
 *                              with the PO, the balance on its trigger) is prepared once; a trigger met by the PO's
 *                              facts (goods ready, inspection released, B/L or AWB captured, delivered, N days after
 *                              the supplier invoice) is recorded, and every open payment's checks are re-run
 *   prepareAllDuePayments()    the daily sweep over active POs (ops.payments.prepare), and the gate-opened event
 *
 * A payment already prepared for a kind (in any state but cancelled) is never prepared again: a paid advance stays
 * the only advance.
 */
const ACTIVE = [
  'sent',
  'acknowledged',
  'in_production',
  'ready',
  'inspected',
  'shipped',
  'delivered',
  'invoiced',
]
const READY = ['ready', 'inspected', 'shipped', 'delivered', 'invoiced', 'closed']
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)

export interface PrepareResult {
  poId: string
  gateOpen: boolean
  prepared: string[]
  triggersMet: number
}

async function factsFor(
  poId: string,
  today: string
): Promise<TriggerFacts & { gateOpen: boolean }> {
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: poId },
    select: {
      orderId: true,
      status: true,
      sentAt: true,
      acknowledgedAt: true,
      readyDateCurrent: true,
      inspections: {
        where: { status: { in: ['released', 'released_with_exception'] } },
        orderBy: { decidedAt: 'desc' },
        take: 1,
        select: { decidedAt: true, createdAt: true },
      },
      invoices: {
        where: { receivedAt: { not: null } },
        orderBy: { receivedAt: 'asc' },
        take: 1,
        select: { receivedAt: true },
      },
    },
  })
  const [gateOpen, transport, delivered] = await Promise.all([
    paymentGateOpen(poId),
    opsDb.document.findFirst({
      where: {
        orderId: po.orderId,
        kind: { in: ['bill_of_lading', 'air_waybill'] },
        status: { not: 'void' },
      },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    opsDb.shipment.findFirst({
      where: { orderId: po.orderId, deliveredAt: { not: null } },
      orderBy: { deliveredAt: 'asc' },
      select: { deliveredAt: true },
    }),
  ])
  const ready = READY.includes(po.status)
    ? day(po.readyDateCurrent) && day(po.readyDateCurrent)! <= today
      ? day(po.readyDateCurrent)
      : today
    : null
  const inspection = po.inspections[0]
  return {
    gateOpen,
    gateOpenOn: gateOpen ? (day(po.acknowledgedAt) ?? day(po.sentAt) ?? today) : null,
    readyOn: ready,
    inspectionReleasedOn: inspection
      ? (day(inspection.decidedAt) ?? day(inspection.createdAt))
      : null,
    billOfLadingOn: day(transport?.createdAt),
    deliveredOn: day(delivered?.deliveredAt) ?? (po.status === 'delivered' ? today : null),
    supplierInvoiceOn: day(po.invoices[0]?.receivedAt),
    today,
  }
}

export async function prepareDuePayments(
  poId: string,
  by?: PaymentActor,
  now = new Date()
): Promise<PrepareResult> {
  const actor: PaymentActor = by ?? { kind: 'assistant' }
  const today = now.toISOString().slice(0, 10)
  const po = await opsDb.supplierPo.findUnique({
    where: { id: poId },
    select: {
      id: true,
      status: true,
      total: true,
      advancePct: true,
      paymentTerms: true,
      payments: { select: { id: true, kind: true, status: true } },
    },
  })
  if (!po || !ACTIVE.includes(po.status))
    return { poId, gateOpen: false, prepared: [], triggersMet: 0 }
  const facts = await factsFor(poId, today)
  if (!facts.gateOpen) return { poId, gateOpen: false, prepared: [], triggersMet: 0 }
  const prepared: string[] = []
  for (const p of paymentPlan({
    total: po.total.toFixed(4),
    advancePct: po.advancePct?.toFixed(4) ?? null,
    paymentTerms: po.paymentTerms,
  })) {
    if (po.payments.some((x) => x.kind === p.kind && x.status !== 'cancelled')) continue
    prepared.push(
      await preparePayment(actor, {
        supplierPoId: poId,
        kind: p.kind,
        // The balance is worked out by payments.ts (total less advances and agreed deductions).
        amount: p.kind === 'advance' ? p.amount : null,
        trigger: p.trigger,
        triggerDays: p.triggerDay,
      })
    )
  }
  const open = await opsDb.supplierPayment.findMany({
    where: { supplierPoId: poId, status: { notIn: ['paid', 'cancelled'] } },
    select: { id: true, trigger: true, triggerDays: true, triggerMetAt: true },
  })
  let triggersMet = 0
  for (const p of open) {
    if (!p.triggerMetAt) {
      const on = triggerMetOn({ trigger: p.trigger, triggerDay: p.triggerDays }, facts)
      if (on) {
        await setTriggerMet(actor, p.id, on)
        triggersMet += 1
      }
    }
    await refreshChecks(actor, p.id)
  }
  return { poId, gateOpen: true, prepared, triggersMet }
}

/** The daily sweep: every active PO with a payment still to prepare or to pay. */
export async function activePoIdsForPayments(): Promise<string[]> {
  const rows = await opsDb.supplierPo.findMany({
    where: {
      status: { in: ACTIVE as never },
      OR: [
        { payments: { none: {} } },
        { payments: { some: { status: { notIn: ['paid', 'cancelled'] } } } },
      ],
    },
    select: { id: true },
    take: 500,
  })
  return rows.map((r) => r.id)
}
