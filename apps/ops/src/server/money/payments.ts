import 'server-only'
import {
  balanceAfterDeductions,
  canSupplierPaymentTransition,
  maskIban,
  paymentReadiness,
  runPaymentChecks,
  TransitionRefused,
  type PaymentCheck,
  type SupplierPaymentStatus,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../../lib/access-core'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { openIban } from '../directory/iban-seal'
import { agreedDeductions, agreeSentDeductions } from '../orders/exceptions/adjustments'
import { getSettings } from '../settings/get'

/**
 * Board 204 · supplier payments (S27-T04; fixed rule: #32 is Never). The ONLY writer of a supplier payment's status,
 * approver, releaser and bank reference (no-payment-without-person.test.ts). The Assistant or a person prepares a
 * payment and the checks run; only the Owner approves, from fresh reads; only a person marks it paid with the bank
 * reference. The trigger supplier_payment_person_guard is the second line. The IBAN is opened server-side for the
 * Owner only; a Helper sees it masked (money.helperSeesBankDetails).
 */
export type PaymentActor =
  | { kind: 'user'; id: string; role: 'owner' | 'helper' }
  | { kind: 'assistant' }
  | { kind: 'system' }
type Actor = PaymentActor
const ACTIVE_PO = [
  'approved',
  'sent',
  'acknowledged',
  'in_production',
  'ready',
  'inspected',
  'shipped',
  'delivered',
  'invoiced',
]

async function loadChecks(paymentId: string, db: Prisma.TransactionClient | typeof opsDb = opsDb) {
  const p = await db.supplierPayment.findUniqueOrThrow({
    where: { id: paymentId },
    select: {
      id: true,
      kind: true,
      amount: true,
      currency: true,
      status: true,
      trigger: true,
      triggerMetAt: true,
      supplierId: true,
      bankAccountId: true,
      supplierPo: {
        select: {
          id: true,
          number: true,
          total: true,
          status: true,
          inspectionRequired: true,
          matchIssues: { where: { status: { in: ['open', 'in_query'] } }, select: { id: true } },
          invoices: { select: { status: true, mismatchAmount: true, currency: true } },
          inspections: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
          payments: {
            where: { status: { in: ['approved', 'paid'] } },
            select: { id: true, amount: true, kind: true },
          },
        },
      },
    },
  })
  const [bank, pendingChange, screen] = await Promise.all([
    p.bankAccountId
      ? db.supplierBankAccount.findUnique({
          where: { id: p.bankAccountId },
          select: { status: true, supersededAt: true, coolingOffUntil: true },
        })
      : null,
    db.supplierBankAccount.count({
      where: { supplierId: p.supplierId, status: 'pending_verification' },
    }),
    db.screeningCheck.findFirst({
      where: { companyId: p.supplierId, result: { not: 'open' } },
      orderBy: { checkedAt: 'desc' },
      select: { result: true, checkedAt: true },
    }),
  ])
  return { p, bank, pendingChange, screen }
}

async function computeChecks(
  paymentId: string,
  db: Prisma.TransactionClient | typeof opsDb = opsDb
): Promise<{ checks: PaymentCheck[]; status: SupplierPaymentStatus }> {
  const [{ p, bank, pendingChange, screen }, [money]] = await Promise.all([
    loadChecks(paymentId, db),
    getSettings(['money'] as const),
  ])
  const others = p.supplierPo.payments.filter((x) => x.id !== p.id)
  const checks = runPaymentChecks({
    kind: p.kind,
    amount: p.amount.toFixed(4),
    poTotal: p.supplierPo.total.toFixed(4),
    approvedOnPo: others.reduce((s, x) => s.add(x.amount), new Prisma.Decimal(0)).toFixed(4),
    matchingGateOpen:
      p.supplierPo.matchIssues.length === 0 && ACTIVE_PO.includes(p.supplierPo.status),
    supplierInvoice:
      p.kind === 'balance'
        ? p.supplierPo.matchIssues.length ||
          p.supplierPo.invoices.some((v) => v.status === 'mismatch')
          ? 'mismatch'
          : 'matched'
        : null,
    // S28 (board 200): a supplier invoice that does not match the PO holds every payment on it.
    invoiceMismatch: (() => {
      const m = p.supplierPo.invoices.find((v) => v.status === 'mismatch')
      if (!m) return null
      const a = m.mismatchAmount ?? new Prisma.Decimal(0)
      return `${a.isNegative() ? '−' : '+'}${m.currency ?? ''} ${a
        .abs()
        .toNumber()
        .toLocaleString('en-US', { maximumFractionDigits: 2 })}`
    })(),
    advancePaid:
      p.kind === 'balance' ? (others.some((x) => x.kind === 'advance') ? true : null) : null,
    trigger: {
      kind: p.trigger,
      met: !!p.triggerMetAt || p.trigger === 'with_po',
      detail: p.triggerMetAt
        ? `Met ${p.triggerMetAt.toISOString().slice(0, 10)}`
        : p.trigger === 'with_po'
          ? 'With the PO'
          : `Waiting: ${p.trigger.replace(/_/g, ' ')}`,
    },
    inspection: {
      required: p.supplierPo.inspectionRequired,
      released: ['released', 'released_with_exception'].includes(
        p.supplierPo.inspections[0]?.status ?? ''
      ),
    },
    bank: bank
      ? {
          status: bank.status,
          superseded: !!bank.supersededAt,
          coolingOffUntil: bank.coolingOffUntil?.toISOString() ?? null,
          changePending: pendingChange > 0,
        }
      : null,
    screening: screen
      ? { clear: screen.result === 'clear', checkedOn: screen.checkedAt.toISOString() }
      : null,
    valueUsd: p.amount.toFixed(4),
    rescreenDays: money.rescreenDays,
    now: new Date().toISOString(),
  })
  const r = paymentReadiness(checks)
  return {
    checks,
    status: r === 'ready' ? 'ready_for_approval' : r === 'blocked' ? 'blocked' : 'checks_pending',
  }
}

async function move(
  tx: Prisma.TransactionClient,
  paymentId: string,
  to: SupplierPaymentStatus,
  actor: Actor,
  data: Prisma.SupplierPaymentUncheckedUpdateManyInput = {},
  ctx: { bankReference?: string | null; zohoMatchConfirmed?: boolean; reason?: string | null } = {}
) {
  const p = await tx.supplierPayment.findUniqueOrThrow({
    where: { id: paymentId },
    select: { status: true, supplierPo: { select: { order: { select: { enquiryId: true } } } } },
  })
  const from = p.status as SupplierPaymentStatus
  if (from === to) {
    if (Object.keys(data).length)
      await tx.supplierPayment.update({ where: { id: paymentId }, data })
    return
  }
  const check = canSupplierPaymentTransition(from, to, {
    ...ctx,
    actor: actor.kind === 'user' ? { kind: 'user', role: actor.role } : { kind: actor.kind },
  })
  if (!check.ok) throw new TransitionRefused(from, to, check.reason)
  await writeTracked(
    tx,
    {
      actor: actor.kind === 'user' ? { kind: 'user', id: actor.id } : { kind: actor.kind },
      enquiryId: p.supplierPo.order.enquiryId,
      subjectType: 'supplier_payment',
      subjectId: paymentId,
      changes: [{ field: 'status', before: from, after: to, kind: 'status', sensitive: true }],
      note: ctx.reason ?? null,
    },
    async (t) => {
      const { count } = await t.supplierPayment.updateMany({
        where: { id: paymentId, status: from },
        data: { ...data, status: to },
      })
      if (!count) throw new TransitionRefused(from, to, 'The payment changed meanwhile; reload')
    }
  )
}

/**
 * Prepare (or refresh) a payment on a supplier PO: the checks run and the payment goes to ready for approval,
 * blocked, or stays checking. The Assistant may call this (#32's prepare step); it never goes further.
 */
export async function preparePayment(
  actor: Actor,
  i: {
    supplierPoId: string
    kind: 'advance' | 'balance' | 'other'
    amount: string | null
    trigger:
      | 'with_po'
      | 'before_dispatch'
      | 'after_inspection'
      | 'on_bill_of_lading'
      | 'on_delivery'
      | 'days_after_invoice'
      | 'other'
    /** For days_after_invoice: the N in "N days after the supplier's invoice". */
    triggerDays?: number | null
  }
): Promise<string> {
  const po = await opsDb.supplierPo.findUnique({
    where: { id: i.supplierPoId },
    select: {
      id: true,
      supplierId: true,
      total: true,
      currency: true,
      status: true,
      payments: {
        where: { kind: i.kind, status: { notIn: ['paid', 'cancelled'] } },
        select: { id: true },
      },
    },
  })
  if (!po || !ACTIVE_PO.includes(po.status))
    throw new SafeError('Pay a PO once it is approved and sent.')
  // The verified, current account; a pending change is never the one paid (it blocks the payment instead).
  const account = await opsDb.supplierBankAccount.findFirst({
    where: { supplierId: po.supplierId, supersededAt: null, status: 'verified' },
    orderBy: { verifiedAt: { sort: 'desc', nulls: 'last' } },
    select: { id: true },
  })
  // A balance with no amount given is the total less the advances and the agreed deductions (S28 board 196).
  const amount =
    i.amount ??
    (i.kind === 'balance' ? await balanceDue(po.id, po.total.toFixed(4), po.currency) : null) ??
    po.total.toFixed(4)
  if (!/^\d+(?:\.\d{1,4})?$/.test(amount)) throw new SafeError('Enter the amount as a number.')
  const paymentId = await opsDb.$transaction(async (tx) => {
    await setActor(
      tx,
      actor.kind === 'user' ? { kind: 'user', id: actor.id } : { kind: actor.kind }
    )
    const existing = po.payments[0]
    if (existing) return existing.id
    const row = await tx.supplierPayment.create({
      data: {
        supplierPoId: po.id,
        supplierId: po.supplierId,
        kind: i.kind,
        amount: new Prisma.Decimal(amount),
        currency: po.currency,
        trigger: i.trigger,
        triggerDays: i.triggerDays ?? null,
        triggerMetAt: i.trigger === 'with_po' ? new Date() : null,
        bankAccountId: account?.id ?? null,
        requestedByKind: actor.kind === 'user' ? 'user' : actor.kind,
        requestedById: actor.kind === 'user' ? actor.id : null,
      },
      select: { id: true },
    })
    return row.id
  }, TX_OPTIONS)
  await refreshChecks(actor, paymentId)
  return paymentId
}

/**
 * Record the date a payment's trigger was met (S27-T04: the B/L captured, the inspection released, the goods ready,
 * N days after the supplier's invoice). Only ever set once, never cleared here; the checks are re-run after it.
 */
export async function setTriggerMet(actor: Actor, paymentId: string, on: string): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(
      tx,
      actor.kind === 'user' ? { kind: 'user', id: actor.id } : { kind: actor.kind }
    )
    await tx.supplierPayment.updateMany({
      where: { id: paymentId, triggerMetAt: null, status: { notIn: ['paid', 'cancelled'] } },
      data: { triggerMetAt: new Date(`${on}T00:00:00Z`) },
    })
  }, TX_OPTIONS)
}

/** Re-run the checks and move the payment to what they say (never to approved or paid). */
export async function refreshChecks(
  actor: Actor,
  paymentId: string
): Promise<SupplierPaymentStatus> {
  const { checks, status } = await computeChecks(paymentId)
  await opsDb.$transaction(async (tx) => {
    await setActor(
      tx,
      actor.kind === 'user' ? { kind: 'user', id: actor.id } : { kind: actor.kind }
    )
    const cur = (
      await tx.supplierPayment.findUniqueOrThrow({
        where: { id: paymentId },
        select: { status: true },
      })
    ).status as SupplierPaymentStatus
    if (
      ['approved', 'paid', 'cancelled'].includes(cur) &&
      !(cur === 'approved' && status === 'blocked')
    ) {
      await tx.supplierPayment.update({
        where: { id: paymentId },
        data: { checks: checks as unknown as Prisma.InputJsonValue },
      })
      return
    }
    const blockedReason =
      status === 'blocked'
        ? (checks.find((c) => c.status === 'fail')?.detail ?? 'A check failed')
        : null
    if (cur === 'draft') await move(tx, paymentId, 'checks_pending', actor)
    const now = cur === 'draft' ? 'checks_pending' : cur
    if (now !== status && !(now === 'blocked' && status === 'ready_for_approval')) {
      if (now === 'blocked' || (now === 'ready_for_approval' && status === 'checks_pending'))
        await move(tx, paymentId, 'checks_pending', actor)
      if (status !== 'checks_pending') await move(tx, paymentId, status, actor)
    } else if (now === 'blocked' && status === 'ready_for_approval') {
      await move(tx, paymentId, 'checks_pending', actor)
      await move(tx, paymentId, 'ready_for_approval', actor)
    }
    await tx.supplierPayment.update({
      where: { id: paymentId },
      data: { checks: checks as unknown as Prisma.InputJsonValue, blockedReason },
    })
  }, TX_OPTIONS)
  return status
}

/** "Approve payment" — the Owner only, every check re-run from fresh reads in the same transaction. */
export async function approveSupplierPayment(
  by: { id: string; role: 'owner' | 'helper' },
  paymentId: string
): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan approves a supplier payment.')
  const { checks, status } = await computeChecks(paymentId)
  if (status !== 'ready_for_approval') {
    const bad = checks
      .filter((c) => c.status === 'fail' || c.status === 'pending')
      .map((c) => c.detail)
    throw new SafeError(`Not every check passes: ${bad.join('; ')}`)
  }
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await move(
      tx,
      paymentId,
      'approved',
      { kind: 'user', id: by.id, role: by.role },
      {
        approvedById: by.id,
        approvedAt: new Date(),
        checks: checks as unknown as Prisma.InputJsonValue,
      }
    )
  }, TX_OPTIONS)
}

/** "Mark as paid…" — a person, with the bank reference and the date it left the bank. */
export async function markSupplierPaymentPaid(
  by: { id: string; role: 'owner' | 'helper' },
  i: { paymentId: string; bankReference: string; paidOn: string }
): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Krishan pays from the bank and records it.')
  const ref = i.bankReference.trim()
  if (ref.length < 3) throw new SafeError('Enter the bank reference.')
  const paidOn = new Date(`${i.paidOn}T00:00:00Z`)
  if (Number.isNaN(paidOn.getTime())) throw new SafeError('Give the date it was paid.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await move(
      tx,
      i.paymentId,
      'paid',
      { kind: 'user', id: by.id, role: by.role },
      { releasedById: by.id, bankReference: ref, paidAt: paidOn },
      { bankReference: ref }
    )
  }, TX_OPTIONS)
}

export interface PaymentView {
  id: string
  status: SupplierPaymentStatus
  kind: string
  amount: string
  currency: string
  supplierName: string
  poNumber: string | null
  pct: number
  checks: PaymentCheck[]
  blockedReason: string | null
  bank: {
    name: string
    beneficiary: string
    iban: string
    swift: string | null
    coolingOffUntil: string | null
  } | null
  reference: string
  paidAt: string | null
  bankReference: string | null
}

/** Board 204: the payment as the viewer may see it (the IBAN masked for anyone but the Owner). */
export async function paymentView(paymentId: string, viewer: OpsUser): Promise<PaymentView | null> {
  const p = await opsDb.supplierPayment.findUnique({
    where: { id: paymentId },
    select: {
      id: true,
      status: true,
      kind: true,
      amount: true,
      currency: true,
      checks: true,
      blockedReason: true,
      paidAt: true,
      bankReference: true,
      supplierId: true,
      supplier: { select: { name: true } },
      supplierPo: { select: { number: true, total: true } },
      bankAccount: {
        select: {
          bankName: true,
          accountName: true,
          ibanEnc: true,
          ibanLast4: true,
          swift: true,
          coolingOffUntil: true,
        },
      },
    },
  })
  if (!p) return null
  const [money] = await getSettings(['money'] as const)
  const full = viewer.role === 'owner' || money.helperSeesBankDetails === 'full'
  const b = p.bankAccount
  return {
    id: p.id,
    status: p.status as SupplierPaymentStatus,
    kind: p.kind,
    amount: p.amount.toFixed(2),
    currency: p.currency,
    supplierName: p.supplier.name,
    poNumber: p.supplierPo.number,
    pct: p.supplierPo.total.isZero()
      ? 0
      : Math.round(p.amount.div(p.supplierPo.total).mul(100).toNumber()),
    checks: (p.checks ?? []) as unknown as PaymentCheck[],
    blockedReason: p.blockedReason,
    bank:
      b && money.helperSeesBankDetails !== 'hidden'
        ? {
            name: b.bankName,
            beneficiary: b.accountName,
            iban: full
              ? maskIban(openIban(b.ibanEnc, p.supplierId), true)
              : maskIban(`xxxx${b.ibanLast4}`, false),
            swift: b.swift,
            coolingOffUntil: b.coolingOffUntil?.toISOString() ?? null,
          }
        : null,
    reference: `${p.supplierPo.number ?? 'PO'} ${p.kind}`,
    paidAt: p.paidAt?.toISOString() ?? null,
    bankReference: p.bankReference,
  }
}

/** "Copy": the instruction text, logged (sensitive). The full IBAN only for the Owner. */
export async function copyInstruction(viewer: OpsUser, paymentId: string): Promise<string> {
  const v = await paymentView(paymentId, viewer)
  if (!v?.bank) throw new SafeError('No bank details to copy.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: viewer.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: viewer.id },
        subjectType: 'supplier_payment',
        subjectId: paymentId,
        changes: [
          {
            field: 'instruction_copied',
            before: null,
            after: new Date().toISOString(),
            kind: 'other',
            sensitive: true,
          },
        ],
      },
      (t) =>
        t.supplierPayment.update({
          where: { id: paymentId },
          data: { instructionCopiedAt: new Date() },
        })
    )
  }, TX_OPTIONS)
  return [
    `Amount: ${v.currency} ${v.amount}`,
    `Beneficiary: ${v.bank.beneficiary}`,
    `Bank: ${v.bank.name}`,
    `IBAN: ${v.bank.iban}`,
    ...(v.bank.swift ? [`SWIFT: ${v.bank.swift}`] : []),
    `Reference: ${v.reference}`,
  ].join('\n')
}

/** The balance due on a PO: total less advances and agreed deductions (S28 board 196). */
export async function balanceDue(
  supplierPoId: string,
  total: string,
  currency: string
): Promise<string> {
  await agreeSentDeductions(opsDb, supplierPoId)
  const [advances, deductions] = await Promise.all([
    opsDb.supplierPayment.findMany({
      where: { supplierPoId, kind: 'advance', status: { not: 'cancelled' }, currency },
      select: { amount: true },
    }),
    agreedDeductions(opsDb, supplierPoId, currency),
  ])
  return balanceAfterDeductions({
    total,
    advances: advances.map((a) => a.amount.toFixed(4)),
    deductions,
  })
}
