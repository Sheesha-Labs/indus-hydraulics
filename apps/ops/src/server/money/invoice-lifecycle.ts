import 'server-only'
import {
  canClientInvoiceTransition,
  creditHoldDue,
  invoiceAllocationState,
  planPaymentReminders,
  TransitionRefused,
  type ClientInvoiceStatus,
  sourceKeys,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'
import { upsertGeneratedTask } from '../tasks/generate'
import { zohoInvoiceGate } from './invoices'

/**
 * Board 203 · the client invoice lifecycle (S27-T03). Every status move asks the machine (ops-core
 * state/client-invoice). Nightly, unpaid invoices past their due date become overdue and a client with an invoice
 * money.creditHoldOverdueDays overdue goes on credit hold (the S17 quotation checks then ask Krishan to send despite
 * it); the hold clears itself when none remain. A dispute freezes the reminders; resolving it re-plans them. #31
 * payment reminders are drafted for the due steps (Draft and ask).
 *
 * Absorbing a short payment and writing an invoice off both change Zoho, so they go through the Zoho outbox
 * (S27-T01) and the invoice moves only once Zoho confirms (completeInvoiceChange).
 */
type Actor = { kind: 'user'; id: string; role: 'owner' | 'helper' } | { kind: 'system' }
const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)

async function moveInvoice(
  tx: Prisma.TransactionClient,
  invoiceId: string,
  to: ClientInvoiceStatus,
  actor: Actor,
  data: Prisma.ClientInvoiceUncheckedUpdateManyInput = {},
  reason: string | null = null,
  extra: { fullyAllocated?: boolean; absorbed?: boolean } = {}
) {
  const c = await tx.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { status: true, kind: true, order: { select: { enquiryId: true } } },
  })
  const from = c.status as ClientInvoiceStatus
  const check = canClientInvoiceTransition(from, to, {
    kind: c.kind,
    actor: actor.kind === 'user' ? { kind: 'user', role: actor.role } : { kind: 'system' },
    reason,
    ...extra,
  })
  if (!check.ok) throw new TransitionRefused(from, to, check.reason)
  await writeTracked(
    tx,
    {
      actor: actor.kind === 'user' ? { kind: 'user', id: actor.id } : { kind: 'system' },
      enquiryId: c.order.enquiryId,
      subjectType: 'client_invoice',
      subjectId: invoiceId,
      changes: [{ field: 'status', before: from, after: to, kind: 'status' }],
      note: reason,
    },
    async (t) => {
      const { count } = await t.clientInvoice.updateMany({
        where: { id: invoiceId, status: from },
        data: { ...data, status: to },
      })
      if (!count) throw new TransitionRefused(from, to, 'The invoice changed meanwhile; reload')
    }
  )
}

/** Nightly: sent or part-paid invoices past due become overdue; then each affected client's credit hold. */
export async function markOverdue(
  today = new Date().toISOString().slice(0, 10)
): Promise<{ overdue: number; holds: number }> {
  const due = await opsDb.clientInvoice.findMany({
    where: {
      kind: 'tax_invoice',
      status: { in: ['sent', 'part_paid'] },
      dueAt: { lt: new Date(`${today}T00:00:00Z`) },
    },
    take: 500,
    select: { id: true, clientId: true },
  })
  for (const d of due)
    await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'system' })
      await moveInvoice(
        tx,
        d.id,
        'overdue',
        { kind: 'system' },
        { overdueSince: new Date(`${today}T00:00:00Z`) }
      )
    }, TX_OPTIONS)
  const clients = await opsDb.clientInvoice.findMany({
    where: { kind: 'tax_invoice', status: { in: ['sent', 'part_paid', 'short_paid', 'overdue'] } },
    distinct: ['clientId'],
    select: { clientId: true },
  })
  const held = await opsDb.clientProfile.findMany({
    where: { creditHold: true },
    select: { companyId: true },
  })
  let holds = 0
  for (const id of new Set([...clients.map((c) => c.clientId), ...held.map((h) => h.companyId)]))
    holds += (await evaluateCreditHold(id, today)) ? 1 : 0
  return { overdue: due.length, holds }
}

/** A client's credit hold, set or cleared by the overdue rule (logged); returns whether the client is on hold. */
export async function evaluateCreditHold(
  clientId: string,
  today = new Date().toISOString().slice(0, 10)
): Promise<boolean> {
  const [[money], invoices, profile] = await Promise.all([
    getSettings(['money'] as const),
    opsDb.clientInvoice.findMany({
      where: { clientId, kind: 'tax_invoice' },
      select: { number: true, dueAt: true, status: true, reminderPlan: true },
    }),
    opsDb.clientProfile.findUnique({
      where: { companyId: clientId },
      select: { creditHold: true, creditHoldReason: true },
    }),
  ])
  if (!profile) return false
  const live = invoices.filter(
    (v) => (v.reminderPlan as { creditHoldAt30?: boolean } | null)?.creditHoldAt30 !== false
  )
  const due = creditHoldDue({
    invoices: live.map((v) => ({ number: v.number, dueAt: key(v.dueAt), status: v.status })),
    today,
    days: money.creditHoldOverdueDays,
  })
  if (due.hold === profile.creditHold && (!due.hold || due.reason === profile.creditHoldReason))
    return due.hold
  const owner = await opsDb.user.findFirst({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    await writeTracked(
      tx,
      {
        actor: { kind: 'system' },
        subjectType: 'company',
        subjectId: clientId,
        changes: [
          { field: 'creditHold', before: profile.creditHold, after: due.hold, kind: 'decision' },
        ],
        note: due.hold
          ? `Credit hold: ${due.reason}`
          : 'Credit hold cleared: nothing 30 days overdue',
      },
      (t) =>
        t.clientProfile.update({
          where: { companyId: clientId },
          data: due.hold
            ? {
                creditHold: true,
                creditHoldReason: due.reason,
                ...(profile.creditHold ? {} : { creditHoldSince: new Date() }),
              }
            : { creditHold: false, creditHoldReason: null, creditHoldSince: null },
        })
    )
    if (due.hold && !profile.creditHold && owner)
      await tx.task.create({
        data: {
          title: `Client on credit hold: ${due.reason}`,
          kind: 'general',
          source: 'assistant',
          dueAt: new Date(),
          assigneeId: owner.id,
          subjectType: 'company',
          subjectId: clientId,
          notes: 'New quotations to this client need your explicit approval.',
        },
      })
  }, TX_OPTIONS)
  return due.hold
}

/** Krishan clears a credit hold by hand, with a reason (logged). */
export async function clearCreditHold(
  by: { id: string; role: 'owner' | 'helper' },
  i: { clientId: string; reason: string }
): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan clears a credit hold.')
  if (i.reason.trim().length < 3) throw new SafeError('Say why the hold is cleared.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'company',
        subjectId: i.clientId,
        changes: [{ field: 'creditHold', before: true, after: false, kind: 'decision' }],
        note: i.reason.trim(),
      },
      (t) =>
        t.clientProfile.update({
          where: { companyId: i.clientId },
          data: { creditHold: false, creditHoldReason: null, creditHoldSince: null },
        })
    )
  }, TX_OPTIONS)
}

/** The payment reminder steps of a sent invoice (#31), on UAE working days. */
export async function planInvoiceReminders(invoiceId: string): Promise<number> {
  const [c, [money]] = await Promise.all([
    opsDb.clientInvoice.findUniqueOrThrow({
      where: { id: invoiceId },
      select: { dueAt: true, reminderPlan: true },
    }),
    getSettings(['money'] as const),
  ])
  if (!c.dueAt) return 0
  const steps = planPaymentReminders({
    dueAt: key(c.dueAt)!,
    steps: money.paymentReminderSteps,
    callTaskAfterDays: money.callTaskAfterDays,
    plan: (c.reminderPlan ?? {}) as Record<string, boolean>,
  })
  await opsDb.$transaction(async (tx) => {
    for (const s of steps)
      await tx.reminderStep.upsert({
        where: {
          sequence_subjectId_step: { sequence: 'payment', subjectId: invoiceId, step: s.step },
        },
        create: {
          sequence: 'payment',
          subjectType: 'client_invoice',
          subjectId: invoiceId,
          step: s.step,
          dueOn: new Date(`${s.dueOn}T00:00:00Z`),
        },
        update: { dueOn: new Date(`${s.dueOn}T00:00:00Z`), status: 'planned' },
      })
  }, TX_OPTIONS)
  return steps.length
}

/** ops.reminders.payments: the due steps of unpaid, undisputed invoices ask #31; the call step makes one task. */
export async function requestDuePaymentReminders(
  today = new Date().toISOString().slice(0, 10)
): Promise<number> {
  const steps = await opsDb.reminderStep.findMany({
    where: {
      sequence: 'payment',
      status: 'planned',
      dueOn: { lte: new Date(`${today}T00:00:00Z`) },
    },
    take: 200,
    select: { id: true, step: true, subjectId: true },
  })
  let n = 0
  for (const s of steps) {
    const c = await opsDb.clientInvoice.findUnique({
      where: { id: s.subjectId },
      select: {
        status: true,
        number: true,
        currency: true,
        amountDue: true,
        amountPaid: true,
        remindersPaused: true,
        dueAt: true,
        clientId: true,
        client: { select: { name: true } },
        order: { select: { enquiryId: true } },
      },
    })
    if (!c || !['sent', 'part_paid', 'overdue'].includes(c.status) || c.remindersPaused) {
      await opsDb.reminderStep.update({ where: { id: s.id }, data: { status: 'skipped' } })
      continue
    }
    if (s.step === 'call') {
      const owner = await opsDb.user.findFirst({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
      const days = c.dueAt
        ? Math.floor((Date.parse(`${today}T00:00:00Z`) - c.dueAt.getTime()) / 86_400_000)
        : 0
      await opsDb.$transaction(async (tx) => {
        // S30-T05: a generated task, one per invoice (payfollow:<invoiceId>:call), gated by tasks.auto.
        await upsertGeneratedTask(tx, {
          sourceKey: sourceKeys.paymentFollowUp(s.subjectId, 'call'),
          title: `Call ${c.client.name.split(/\s+/)[0]} about ${c.number ?? 'the invoice'} (${c.currency} ${c.amountDue.sub(c.amountPaid).toFixed(2)}, ${days} days overdue)`,
          kind: 'payment_follow_up',
          dueAt: new Date(),
          assigneeId: owner?.id ?? null,
          enquiryId: c.order.enquiryId,
          subjectType: 'client_invoice',
          subjectId: s.subjectId,
        })
        await tx.reminderStep.update({ where: { id: s.id }, data: { status: 'sent' } })
      }, TX_OPTIONS)
    } else
      await requestAction({
        actionKey: 'payment_reminders',
        subjectType: 'client_invoice',
        subjectId: s.subjectId,
        enquiryId: c.order.enquiryId,
        trigger: 'cron.payment_reminders',
        origin: 'live',
        sourceVersion: s.step,
      })
    n++
  }
  return n
}

/** The client disputes: reminders freeze and every planned step is cancelled. */
export async function markDisputed(
  by: { id: string; role: 'owner' | 'helper' },
  i: { invoiceId: string; reason: string }
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await moveInvoice(
      tx,
      i.invoiceId,
      'disputed',
      { kind: 'user', id: by.id, role: by.role },
      { disputedAt: new Date(), disputeReason: i.reason.trim(), remindersPaused: true },
      i.reason.trim()
    )
    await tx.reminderStep.updateMany({
      where: { sequence: 'payment', subjectId: i.invoiceId, status: 'planned' },
      data: { status: 'cancelled' },
    })
  }, TX_OPTIONS)
}

/** The dispute resolved (a credit note, or no change): back to sent or overdue, reminders re-planned. */
export async function resolveDispute(
  by: { id: string; role: 'owner' | 'helper' },
  invoiceId: string
): Promise<void> {
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { dueAt: true },
  })
  const overdue = !!c.dueAt && c.dueAt < new Date(new Date().toISOString().slice(0, 10))
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await moveInvoice(
      tx,
      invoiceId,
      overdue ? 'overdue' : 'sent',
      { kind: 'user', id: by.id, role: by.role },
      { remindersPaused: false },
      'Dispute resolved'
    )
  }, TX_OPTIONS)
  await planInvoiceReminders(invoiceId)
}

/**
 * Absorb a short payment as bank charges / write an invoice off (board 203, the Owner's). Both are recorded in Zoho
 * first (S27-T01 outbox: bank charges on the customer payment per money.absorbMethod; POST …/writeoff with the
 * reason); the invoice moves only once Zoho confirms (completeInvoiceChange). Refused while Zoho is not connected
 * with write access, or in dry run.
 */
export async function absorbOrWriteOff(
  by: { id: string; role: 'owner' | 'helper' },
  i: { invoiceId: string; what: 'absorb' | 'write_off'; reason?: string | null | undefined }
): Promise<{ queued: true }> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan does this.')
  const gate = await zohoInvoiceGate()
  if (!gate.ok)
    throw new SafeError(
      `${i.what === 'absorb' ? 'Absorbing a short payment' : 'Writing an invoice off'} is recorded in Zoho first. ${gate.reason}.`
    )
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: i.invoiceId },
    select: { status: true, kind: true, zohoInvoiceId: true },
  })
  if (c.kind !== 'tax_invoice')
    throw new SafeError('Only a tax invoice is absorbed or written off.')
  if (!c.zohoInvoiceId) throw new SafeError('This invoice is not in Zoho yet; wait for its push.')
  const { enqueueZohoPush } = await import('../zoho/outbox')
  if (i.what === 'absorb') {
    if (c.status !== 'short_paid') throw new SafeError('Only a short-paid invoice is absorbed.')
    await enqueueZohoPush({ kind: 'bank_charges', localId: i.invoiceId, version: 1 })
    return { queued: true }
  }
  const reason = (i.reason ?? '').trim()
  if (reason.length < 3) throw new SafeError('Say why it is written off.')
  if (!['overdue', 'disputed'].includes(c.status))
    throw new SafeError('Only an overdue or disputed invoice is written off.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await tx.clientInvoice.update({
      where: { id: i.invoiceId },
      data: { writeOffReason: reason, writtenOffById: by.id },
    })
  }, TX_OPTIONS)
  await enqueueZohoPush({ kind: 'writeoff', localId: i.invoiceId, version: 1 })
  return { queued: true }
}

/** Zoho confirmed the write-off or the bank charges: the invoice moves through the machine as the Owner's act. */
export async function completeInvoiceChange(
  invoiceId: string,
  what: 'writeoff' | 'bank_charges'
): Promise<void> {
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      status: true,
      total: true,
      amountPaid: true,
      writtenOffById: true,
      writeOffReason: true,
      allocations: {
        orderBy: { payment: { receivedAt: 'desc' } },
        take: 1,
        select: { paymentId: true },
      },
    },
  })
  const owner =
    c.writtenOffById ??
    (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
  const actor = { kind: 'user' as const, id: owner, role: 'owner' as const }
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: owner })
    if (what === 'writeoff') {
      if (c.status === 'written_off') return
      await moveInvoice(
        tx,
        invoiceId,
        'written_off',
        actor,
        { writtenOffAt: new Date() },
        c.writeOffReason
      )
      await tx.reminderStep.updateMany({
        where: { sequence: 'payment', subjectId: invoiceId, status: 'planned' },
        data: { status: 'cancelled' },
      })
      return
    }
    if (c.status !== 'short_paid') return
    const short = c.total.sub(c.amountPaid)
    const a = c.allocations[0]
    if (a)
      await tx.paymentAllocation.update({
        where: { paymentId_invoiceId: { paymentId: a.paymentId, invoiceId } },
        data: { absorbedShortfall: short },
      })
    await moveInvoice(
      tx,
      invoiceId,
      'paid',
      actor,
      { amountPaid: c.total },
      'Absorbed as bank charges',
      {
        absorbed: true,
      }
    )
  }, TX_OPTIONS)
}

/** Apply what Zoho says was received (S24 mirror) to the invoice's status through the machine. */
export async function applyAllocations(invoiceId: string): Promise<ClientInvoiceStatus> {
  const [[money], c] = await Promise.all([
    getSettings(['money'] as const),
    opsDb.clientInvoice.findUniqueOrThrow({
      where: { id: invoiceId },
      select: {
        status: true,
        total: true,
        advanceDeducted: true,
        // S27-T06 (board 207): a payment held for the wrong entity never counts towards the invoice.
        allocations: {
          where: { payment: { status: { not: 'held_wrong_entity' } } },
          select: { amount: true },
        },
      },
    }),
  ])
  const st = invoiceAllocationState({
    total: c.total.toFixed(4),
    advanceAllocated: c.advanceDeducted.toFixed(4),
    allocations: c.allocations.map((a) => a.amount.toFixed(4)),
    shortPaidPct: money.shortPaidPct,
  })
  const from = c.status as ClientInvoiceStatus
  if (st.status === 'sent' || st.status === from) return from
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    await moveInvoice(
      tx,
      invoiceId,
      st.status,
      { kind: 'system' },
      { amountPaid: c.total.sub(st.remaining) },
      null,
      { fullyAllocated: st.status === 'paid' }
    )
  }, TX_OPTIONS)
  return st.status
}

export interface InvoiceLifecycleView {
  id: string
  number: string
  status: ClientInvoiceStatus
  clientName: string
  clientId: string
  currency: string
  total: string
  advance: string
  received: Array<{ on: string; amount: string; paymentId: string }>
  /** S27-T06 (board 207): payments held for the wrong entity, and cross-currency receipts with their FX. */
  held: Array<{ paymentId: string; reason: string }>
  fx: Array<{ paid: string; rate: string | null; differenceAed: string }>
  allocation: ReturnType<typeof invoiceAllocationState>
  dueAt: string | null
  disputeReason: string | null
  creditHold: { on: boolean; reason: string | null }
  reminders: Array<{ step: string; dueOn: string; status: string }>
  shortPaidPct: number
}

/** Board 203: one tax invoice from issue to paid, by its full number (INDUS/INV…). */
export async function invoiceLifecycleView(no: string): Promise<InvoiceLifecycleView | null> {
  const c = await opsDb.clientInvoice.findFirst({
    where: { number: no },
    select: {
      id: true,
      number: true,
      status: true,
      currency: true,
      total: true,
      advanceDeducted: true,
      dueAt: true,
      disputeReason: true,
      clientId: true,
      client: {
        select: {
          name: true,
          clientProfile: { select: { creditHold: true, creditHoldReason: true } },
        },
      },
      allocations: {
        select: {
          amount: true,
          fxDifferenceAed: true,
          payment: {
            select: {
              id: true,
              receivedAt: true,
              status: true,
              heldReason: true,
              amount: true,
              currency: true,
              bankRateToAed: true,
            },
          },
        },
      },
    },
  })
  if (!c) return null
  const counted = c.allocations.filter((a) => a.payment.status !== 'held_wrong_entity')
  const [[money], reminders] = await Promise.all([
    getSettings(['money'] as const),
    opsDb.reminderStep.findMany({
      where: { sequence: 'payment', subjectId: c.id },
      orderBy: { dueOn: 'asc' },
      select: { step: true, dueOn: true, status: true },
    }),
  ])
  return {
    id: c.id,
    number: c.number ?? no,
    status: c.status as ClientInvoiceStatus,
    clientName: c.client.name,
    clientId: c.clientId,
    currency: c.currency,
    total: c.total.toFixed(2),
    advance: c.advanceDeducted.toFixed(2),
    received: counted.map((a) => ({
      on: key(a.payment.receivedAt)!,
      amount: a.amount.toFixed(2),
      paymentId: a.payment.id,
    })),
    held: c.allocations
      .filter((a) => a.payment.status === 'held_wrong_entity')
      .map((a) => ({
        paymentId: a.payment.id,
        reason: a.payment.heldReason ?? 'Paid to another entity',
      })),
    fx: counted
      .filter((a) => a.payment.currency !== c.currency)
      .map((a) => ({
        paid: `${a.payment.currency} ${a.payment.amount.toFixed(2)}`,
        rate: a.payment.bankRateToAed?.toFixed(4) ?? null,
        differenceAed: a.fxDifferenceAed.toFixed(2),
      })),
    allocation: invoiceAllocationState({
      total: c.total.toFixed(4),
      advanceAllocated: c.advanceDeducted.toFixed(4),
      allocations: counted.map((a) => a.amount.toFixed(4)),
      shortPaidPct: money.shortPaidPct,
    }),
    dueAt: key(c.dueAt),
    disputeReason: c.disputeReason,
    creditHold: {
      on: !!c.client.clientProfile?.creditHold,
      reason: c.client.clientProfile?.creditHoldReason ?? null,
    },
    reminders: reminders.map((r) => ({ step: r.step, dueOn: key(r.dueOn)!, status: r.status })),
    shortPaidPct: money.shortPaidPct,
  }
}
