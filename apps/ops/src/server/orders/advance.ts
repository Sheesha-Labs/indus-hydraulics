import 'server-only'
import { matchAdvancePayment, planAdvanceReminders, type AdvanceMatch } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEventOrThrow } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { holidaysFor } from '../mail-send/slot'
import { getSettings } from '../settings/get'
import { changeOrderStage } from './stage'

/**
 * The client's advance (S24-T03, board 40). Zoho Books is the source of truth for money: Ops mirrors the payment and
 * allocates it to the advance proforma; nothing here records a payment that did not happen.
 *
 *   planAdvanceSteps     the OA and PI left: the request is the email itself; reminders on working days 7 and 14
 *   dueAdvanceReminders  each due reminder on an unpaid proforma of an order still in Advance asks #27 (Draft and ask)
 *   matchPayment         a payment against the open proformas: a match at or above the release percentage pays the
 *                        proforma, moves the order to Production and releases the held supplier POs; a partial pays
 *                        part and the hold continues; ambiguous or unmatched asks match_payment (a person decides)
 *   markReceivedManually a person records a receipt that is not in Zoho yet ("Not in Zoho yet"; S27 links it)
 */
export const ADVANCE_RECEIVED = 'ops/order.advance.received' as const
const key = (d: Date) => d.toISOString().slice(0, 10)

export async function planAdvanceSteps(orderId: string, sentAt: Date): Promise<number> {
  const pi = await opsDb.clientInvoice.findFirst({
    where: { orderId, kind: 'proforma_advance', status: { not: 'void' } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  })
  if (!pi) return 0
  const [[orders, weekends], holidays] = await Promise.all([
    getSettings(['orders', 'calendar.country_weekends'] as const),
    holidaysFor(['AE'], sentAt),
  ])
  const plan = planAdvanceReminders(key(sentAt), orders.advanceReminderDays, {
    country: 'AE',
    holidays,
    weekends,
  })
  const r = await opsDb.reminderStep.createMany({
    data: plan.map((p) => ({
      sequence: 'advance',
      subjectType: 'client_invoice' as const,
      subjectId: pi.id,
      step: p.step,
      dueOn: new Date(`${p.dueOn}T00:00:00Z`),
      status: p.step === 'request' ? 'sent' : 'planned',
    })),
    skipDuplicates: true,
  })
  return r.count
}

export async function dueAdvanceReminders(
  now = new Date()
): Promise<{ requested: number; skipped: number }> {
  const steps = await opsDb.reminderStep.findMany({
    where: {
      sequence: 'advance',
      status: 'planned',
      dueOn: { lte: new Date(`${key(now)}T00:00:00Z`) },
    },
    orderBy: { dueOn: 'asc' },
    take: 100,
    select: { id: true, step: true, subjectId: true },
  })
  let requested = 0
  let skipped = 0
  for (const s of steps) {
    const pi = await opsDb.clientInvoice.findUnique({
      where: { id: s.subjectId },
      select: { status: true, order: { select: { stage: true, enquiryId: true } } },
    })
    if (
      !pi ||
      ['paid', 'void', 'written_off'].includes(pi.status) ||
      pi.order.stage !== 'advance'
    ) {
      await opsDb.reminderStep.update({ where: { id: s.id }, data: { status: 'skipped' } })
      skipped += 1
      continue
    }
    await requestAction({
      actionKey: 'advance_reminders',
      subjectType: 'client_invoice',
      subjectId: s.subjectId,
      enquiryId: pi.order.enquiryId,
      trigger: 'cron.advance_reminders',
      origin: 'live',
      sourceVersion: s.step,
    })
    await opsDb.reminderStep.update({ where: { id: s.id }, data: { status: 'proposed' } })
    requested += 1
  }
  return { requested, skipped }
}

/** Allocate a payment to an advance proforma, inside the caller's transaction. */
export async function allocateAdvance(
  tx: Prisma.TransactionClient,
  i: {
    paymentId: string
    invoiceId: string
    amount: number
    releasePct: number
    actor: { kind: 'user'; id: string } | { kind: 'system' } | { kind: 'assistant' }
    actionId?: string | null
  }
): Promise<{ orderId: string; released: boolean; pct: number }> {
  const pi = await tx.clientInvoice.findUniqueOrThrow({
    where: { id: i.invoiceId },
    select: {
      orderId: true,
      amountDue: true,
      amountPaid: true,
      number: true,
      order: { select: { stage: true, enquiryId: true } },
    },
  })
  const due = Number(pi.amountDue)
  const paid = Number(pi.amountPaid) + i.amount
  const pct = due > 0 ? Math.round((paid / due) * 10000) / 100 : 100
  const released = pct + 1e-9 >= i.releasePct
  await tx.paymentAllocation.upsert({
    where: { paymentId_invoiceId: { paymentId: i.paymentId, invoiceId: i.invoiceId } },
    create: {
      paymentId: i.paymentId,
      invoiceId: i.invoiceId,
      amount: new Prisma.Decimal(i.amount.toFixed(2)),
      absorbedShortfall: new Prisma.Decimal(released ? Math.max(0, due - paid).toFixed(2) : '0'),
    },
    update: {},
  })
  await tx.paymentReceived.update({ where: { id: i.paymentId }, data: { status: 'allocated' } })
  await writeTracked(
    tx,
    {
      actor: i.actor,
      actionId: i.actionId ?? null,
      enquiryId: pi.order.enquiryId,
      subjectType: 'client_invoice',
      subjectId: i.invoiceId,
      changes: [
        {
          field: 'amountPaid',
          before: pi.amountPaid.toString(),
          after: paid.toFixed(2),
          kind: 'money',
        },
      ],
      note: `${pi.number ?? 'Advance'}: ${pct}% received${released ? ' · released' : ' · hold continues'}`,
    },
    async (t) => {
      await t.clientInvoice.update({
        where: { id: i.invoiceId },
        data: {
          amountPaid: new Prisma.Decimal(paid.toFixed(2)),
          status: released ? 'paid' : 'part_paid',
        },
      })
      if (released)
        await t.order.update({ where: { id: pi.orderId }, data: { advanceReceivedAt: new Date() } })
    }
  )
  if (released) {
    await tx.reminderStep.updateMany({
      where: {
        sequence: 'advance',
        subjectId: i.invoiceId,
        status: { in: ['planned', 'proposed'] },
      },
      data: { status: 'cancelled' },
    })
    if (pi.order.stage === 'advance')
      await changeOrderStage(tx, {
        orderId: pi.orderId,
        to: 'production',
        actor: i.actor,
        actionId: i.actionId ?? null,
        note: 'Advance received',
      })
  }
  return { orderId: pi.orderId, released, pct }
}

async function openAdvances() {
  const rows = await opsDb.clientInvoice.findMany({
    where: { kind: 'proforma_advance', status: { in: ['sent', 'part_paid', 'overdue'] } },
    select: {
      id: true,
      number: true,
      clientId: true,
      amountDue: true,
      amountPaid: true,
      currency: true,
      order: { select: { clientPoNumber: true, quotation: { select: { number: true } } } },
    },
    take: 500,
  })
  return rows.map((r) => ({
    invoiceId: r.id,
    number: r.number ?? '',
    clientId: r.clientId,
    amountDue: Number(r.amountDue) - Number(r.amountPaid),
    currency: r.currency,
    clientPoNumber: r.order.clientPoNumber,
    quotationNumber: r.order.quotation?.number ?? null,
  }))
}

/** A payment (from Zoho or recorded by hand) against the open advance proformas. */
export async function matchPayment(paymentId: string): Promise<AdvanceMatch> {
  const p = await opsDb.paymentReceived.findUniqueOrThrow({
    where: { id: paymentId },
    select: { amount: true, currency: true, reference: true, clientId: true, status: true },
  })
  if (p.status === 'allocated') return { kind: 'none', reason: 'no_open_proforma' }
  const [[orders], open] = await Promise.all([getSettings(['orders'] as const), openAdvances()])
  const m = matchAdvancePayment(
    {
      amount: Number(p.amount),
      currency: p.currency,
      reference: p.reference,
      clientId: p.clientId,
    },
    open,
    orders.advanceReleasePct
  )
  if (m.kind === 'match' || m.kind === 'partial') {
    const out = await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'system' })
      return allocateAdvance(tx, {
        paymentId,
        invoiceId: m.invoiceId,
        amount: Number(p.amount),
        releasePct: orders.advanceReleasePct,
        actor: { kind: 'system' },
      })
    }, TX_OPTIONS)
    if (out.released)
      await emitEventOrThrow({
        name: ADVANCE_RECEIVED,
        id: `advance-received:${out.orderId}`,
        data: { orderId: out.orderId },
      })
    return m
  }
  // Ambiguous or unmatched: a person decides (match_payment, Suggest).
  await requestAction({
    actionKey: 'match_payment',
    subjectType: 'client_invoice',
    subjectId: paymentId,
    trigger: 'zoho.payment',
    origin: 'live',
    sourceVersion: `payment:${paymentId}`,
  })
  return m
}

/** Board 40 "Mark received manually": a receipt not in Zoho yet, allocated to the order's proforma. */
export async function markReceivedManually(
  by: { id: string },
  i: { orderId: string; amount: number; receivedOn: string; reference: string; reason: string }
): Promise<{ released: boolean; pct: number }> {
  if (!(i.amount > 0)) throw new SafeError('Enter the amount received.')
  if (i.reason.trim().length < 3) throw new SafeError('Say how you know it was received.')
  const pi = await opsDb.clientInvoice.findFirst({
    where: {
      orderId: i.orderId,
      kind: 'proforma_advance',
      status: { in: ['sent', 'part_paid', 'overdue', 'draft'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, currency: true, clientId: true },
  })
  if (!pi) throw new SafeError('This order has no open advance proforma.')
  const [orders] = await getSettings(['orders'] as const)
  const out = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const pay = await tx.paymentReceived.create({
      data: {
        clientId: pi.clientId,
        amount: new Prisma.Decimal(i.amount.toFixed(2)),
        currency: pi.currency,
        receivedAt: new Date(`${i.receivedOn}T00:00:00Z`),
        reference: `${i.reference.trim()} · manual: ${i.reason.trim()}`.slice(0, 300),
        manualById: by.id,
      },
      select: { id: true },
    })
    return allocateAdvance(tx, {
      paymentId: pay.id,
      invoiceId: pi.id,
      amount: i.amount,
      releasePct: orders.advanceReleasePct,
      actor: { kind: 'user', id: by.id },
    })
  }, TX_OPTIONS)
  if (out.released)
    await emitEventOrThrow({
      name: ADVANCE_RECEIVED,
      id: `advance-received:${out.orderId}`,
      data: { orderId: out.orderId },
    })
  return { released: out.released, pct: out.pct }
}

/** Zoho customer payments mirrored (S20's poll calls this after its page commits); new ones are matched. */
export async function mirrorZohoPayments(
  rows: ReadonlyArray<{
    id: string
    amount: number
    currency: string
    date: string
    reference: string | null
    customerId: string | null
  }>
): Promise<string[]> {
  if (!rows.length) return []
  const clients = await opsDb.company.findMany({
    where: { zohoContactId: { in: rows.map((r) => r.customerId).filter((x): x is string => !!x) } },
    select: { id: true, zohoContactId: true },
  })
  const fresh: string[] = []
  for (const r of rows) {
    const existing = await opsDb.paymentReceived.findUnique({
      where: { zohoPaymentId: r.id },
      select: { id: true },
    })
    if (existing) continue
    const p = await opsDb.paymentReceived.create({
      data: {
        zohoPaymentId: r.id,
        clientId: clients.find((c) => c.zohoContactId === r.customerId)?.id ?? null,
        amount: new Prisma.Decimal(r.amount.toFixed(2)),
        currency: r.currency,
        receivedAt: new Date(`${r.date}T00:00:00Z`),
        reference: r.reference,
      },
      select: { id: true },
    })
    fresh.push(p.id)
  }
  return fresh
}

/** Board 40 "Send reminder now": #27 for the proforma at once (Draft and ask). */
export async function remindNow(orderId: string, requestedById: string): Promise<void> {
  const pi = await opsDb.clientInvoice.findFirst({
    where: { orderId, kind: 'proforma_advance', status: { in: ['sent', 'part_paid', 'overdue'] } },
    select: { id: true, order: { select: { enquiryId: true } } },
  })
  if (!pi) throw new SafeError('There is no unpaid advance proforma to remind about.')
  await requestAction({
    actionKey: 'advance_reminders',
    subjectType: 'client_invoice',
    subjectId: pi.id,
    enquiryId: pi.order.enquiryId,
    trigger: 'person',
    origin: 'live',
    sourceVersion: `now:${Date.now()}`,
    requestedById,
  })
}

/** Board 40 toggle "Hold supplier POs until the advance is received" (the Owner's), before any PO is sent. */
export async function setHoldPos(
  by: { id: string },
  orderId: string,
  hold: boolean
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const o = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { holdSupplierPosUntilAdvance: true, enquiryId: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: o.enquiryId,
        subjectType: 'order',
        subjectId: orderId,
        changes: [
          {
            field: 'holdSupplierPosUntilAdvance',
            before: String(o.holdSupplierPosUntilAdvance),
            after: String(hold),
            kind: 'decision',
          },
        ],
      },
      async (t) => {
        await t.order.update({
          where: { id: orderId },
          data: { holdSupplierPosUntilAdvance: hold },
        })
        await t.supplierPo.updateMany({
          where: { orderId, status: { in: ['draft', 'awaiting_approval'] } },
          data: { holdUntilClientAdvance: hold },
        })
      }
    )
  }, TX_OPTIONS)
}
