import { TransitionRefused, type ActivityEventDraft, type TransitionCheck } from './enquiry'
import type { SupplierPaymentStatus } from './labels'

/**
 * The supplier payment machine (S27-T04; 06 §9.10, ADR-08 fixed rule: #32 supplier_payments is Never). Pure. The
 * Assistant prepares and checks; only a person approves (the Owner) and only a person marks it paid, with the bank
 * reference or a confirmed Zoho match. The database trigger supplier_payment_person_guard repeats the rule.
 *
 *   (prepared) → draft
 *   draft → checks_pending                    the checks run
 *   checks_pending → ready_for_approval       every check passes
 *   checks_pending | ready_for_approval | approved → blocked   a check fails (a bank change, an invoice mismatch)
 *   blocked → checks_pending                  the cause is resolved; the checks run again
 *   ready_for_approval → checks_pending       refreshed
 *   ready_for_approval → approved             the Owner, a person
 *   approved → paid                           a person, with the bank reference or a confirmed Zoho match
 *   draft … approved → cancelled              with a reason
 */

/** Where the Assistant may take a payment, and no further. */
export const ASSISTANT_MAY_REACH: readonly SupplierPaymentStatus[] = [
  'draft',
  'checks_pending',
  'ready_for_approval',
  'blocked',
]

export const SUPPLIER_PAYMENT_MACHINE_WORD: Record<SupplierPaymentStatus, string> = {
  draft: 'Draft',
  checks_pending: 'Checking',
  blocked: 'Blocked',
  ready_for_approval: 'Ready for approval',
  approved: 'Approved',
  paid: 'Paid',
  cancelled: 'Cancelled',
}

export interface SupplierPaymentContext {
  actor?: { kind: 'user' | 'assistant' | 'system'; role?: 'owner' | 'helper' }
  bankReference?: string | null
  zohoMatchConfirmed?: boolean
  reason?: string | null
}

type Guard = (c: SupplierPaymentContext) => string | null
interface Rule {
  from: readonly SupplierPaymentStatus[]
  to: SupplierPaymentStatus
  guard?: Guard
}

const person: Guard = (c) =>
  c.actor?.kind === 'user' ? null : 'Only a person does this, never the Assistant'

export const SUPPLIER_PAYMENT_RULES: readonly Rule[] = [
  { from: ['draft'], to: 'checks_pending' },
  { from: ['checks_pending'], to: 'ready_for_approval' },
  { from: ['checks_pending', 'ready_for_approval', 'approved'], to: 'blocked' },
  { from: ['blocked', 'ready_for_approval'], to: 'checks_pending' },
  {
    from: ['ready_for_approval'],
    to: 'approved',
    guard: (c) =>
      person(c) ?? (c.actor?.role === 'owner' ? null : 'Only Krishan approves a supplier payment'),
  },
  {
    from: ['approved'],
    to: 'paid',
    guard: (c) =>
      person(c) ??
      (c.bankReference?.trim() || c.zohoMatchConfirmed
        ? null
        : 'Enter the bank reference, or confirm the Zoho match'),
  },
  {
    from: ['draft', 'checks_pending', 'blocked', 'ready_for_approval', 'approved'],
    to: 'cancelled',
    guard: (c) => (c.reason?.trim() ? null : 'Say why the payment is cancelled'),
  },
]

const BY_EDGE = new Map<string, Rule>()
for (const r of SUPPLIER_PAYMENT_RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r)

export function supplierPaymentEdges(): ReadonlyArray<
  readonly [SupplierPaymentStatus, SupplierPaymentStatus]
> {
  return [...BY_EDGE.keys()].map(
    (k) => k.split('>') as [SupplierPaymentStatus, SupplierPaymentStatus]
  )
}

export function canSupplierPaymentTransition(
  from: SupplierPaymentStatus,
  to: SupplierPaymentStatus,
  ctx: SupplierPaymentContext = {}
): TransitionCheck {
  if (from === to)
    return { ok: false, reason: `It is already ${SUPPLIER_PAYMENT_MACHINE_WORD[to]}` }
  const rule = BY_EDGE.get(`${from}>${to}`)
  if (!rule)
    return {
      ok: false,
      reason: `${SUPPLIER_PAYMENT_MACHINE_WORD[from]} cannot move to ${SUPPLIER_PAYMENT_MACHINE_WORD[to]}`,
    }
  const reason = rule.guard?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function supplierPaymentTransition(
  from: SupplierPaymentStatus,
  to: SupplierPaymentStatus,
  ctx: SupplierPaymentContext = {}
): ActivityEventDraft {
  const c = canSupplierPaymentTransition(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return {
    kind: 'status',
    field: 'status',
    before: from,
    after: to,
    ...(ctx.reason ? { reason: ctx.reason } : {}),
  }
}
