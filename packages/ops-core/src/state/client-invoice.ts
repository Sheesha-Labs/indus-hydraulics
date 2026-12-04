import { TransitionRefused, type ActivityEventDraft, type TransitionCheck } from './enquiry'
import type { ClientInvoiceStatus } from './labels'

/**
 * The client invoice machine (S27-T03; 06 §9.9). Pure. Zoho wins on amounts and statuses; the machine says which moves
 * are possible and who may make them.
 *   draft → sent | void                         void only from draft (the S26 trigger refuses it later for tax invoices)
 *   sent | overdue → part_paid
 *   sent | part_paid | overdue → short_paid     received ≥ money.shortPaidPct of what was due
 *   short_paid → paid                           absorbed as bank charges (the Owner), or the rest received
 *   sent | part_paid | short_paid | overdue → paid   fully allocated
 *   sent | part_paid → overdue                  nightly, past the due date
 *   sent | part_paid | overdue → disputed       reminders freeze
 *   disputed → sent | overdue                   resolved
 *   overdue | disputed → written_off            the Owner, after Zoho confirms
 * A credit note: draft → sent; sent → void only by a reversal in Zoho.
 */
export interface ClientInvoiceContext {
  kind?: 'tax_invoice' | 'proforma_advance' | 'credit_note'
  actor?: { kind: 'user' | 'assistant' | 'system'; role?: 'owner' | 'helper' }
  /** short_paid → paid: the shortfall absorbed as bank charges (the Owner's). */
  absorbed?: boolean
  /** short_paid → paid: Zoho shows the rest received. */
  fullyAllocated?: boolean
  /** A credit note voided by a reversal in Zoho. */
  zohoReversal?: boolean
  reason?: string | null
}

type Guard = (c: ClientInvoiceContext) => string | null
interface Rule {
  from: readonly ClientInvoiceStatus[]
  to: ClientInvoiceStatus
  guard?: Guard
}
const owner: Guard = (c) =>
  c.actor?.kind === 'user' && c.actor.role === 'owner' ? null : 'Only Krishan does this'
const notCreditNote: Guard = (c) =>
  c.kind === 'credit_note' ? 'A credit note does not move this way' : null

export const CLIENT_INVOICE_RULES: readonly Rule[] = [
  { from: ['draft'], to: 'sent' },
  { from: ['draft'], to: 'void' },
  {
    from: ['sent'],
    to: 'void',
    guard: (c) =>
      c.kind === 'credit_note' && c.zohoReversal
        ? null
        : 'Only a credit note reversed in Zoho is voided after sending',
  },
  { from: ['sent', 'overdue'], to: 'part_paid', guard: notCreditNote },
  { from: ['sent', 'part_paid', 'overdue'], to: 'short_paid', guard: notCreditNote },
  {
    from: ['short_paid'],
    to: 'paid',
    guard: (c) =>
      c.fullyAllocated
        ? null
        : c.absorbed
          ? owner(c)
          : 'Absorb the difference as bank charges first',
  },
  { from: ['sent', 'part_paid', 'overdue'], to: 'paid', guard: notCreditNote },
  { from: ['sent', 'part_paid'], to: 'overdue', guard: notCreditNote },
  {
    from: ['sent', 'part_paid', 'overdue'],
    to: 'disputed',
    guard: (c) => notCreditNote(c) ?? (c.reason?.trim() ? null : 'Say what the client disputes'),
  },
  { from: ['disputed'], to: 'sent' },
  { from: ['disputed'], to: 'overdue' },
  {
    from: ['overdue', 'disputed'],
    to: 'written_off',
    guard: (c) => owner(c) ?? (c.reason?.trim() ? null : 'Say why it is written off'),
  },
]

const BY_EDGE = new Map<string, Rule>()
for (const r of CLIENT_INVOICE_RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r)

export function clientInvoiceEdges(): ReadonlyArray<
  readonly [ClientInvoiceStatus, ClientInvoiceStatus]
> {
  return [...BY_EDGE.keys()].map((k) => k.split('>') as [ClientInvoiceStatus, ClientInvoiceStatus])
}

export function canClientInvoiceTransition(
  from: ClientInvoiceStatus,
  to: ClientInvoiceStatus,
  ctx: ClientInvoiceContext = {}
): TransitionCheck {
  if (from === to) return { ok: false, reason: `It is already ${to.replace('_', ' ')}` }
  const rule = BY_EDGE.get(`${from}>${to}`)
  if (!rule)
    return { ok: false, reason: `${from.replace('_', ' ')} cannot move to ${to.replace('_', ' ')}` }
  const reason = rule.guard?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function clientInvoiceTransition(
  from: ClientInvoiceStatus,
  to: ClientInvoiceStatus,
  ctx: ClientInvoiceContext = {}
): ActivityEventDraft {
  const c = canClientInvoiceTransition(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return {
    kind: 'status',
    field: 'status',
    before: from,
    after: to,
    ...(ctx.reason ? { reason: ctx.reason } : {}),
  }
}
