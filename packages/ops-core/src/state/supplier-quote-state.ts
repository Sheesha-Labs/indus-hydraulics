import type { ActivityEventDraft, TransitionCheck } from './enquiry'
import { TransitionRefused } from './enquiry'
import { SUPPLIER_QUOTE_STATUS_WORD, type SupplierQuoteStatus } from './labels'

/**
 * The supplier quote machine (S15-T03; 06-map-schema §9.4, architecture §5.2). A capture lands in `capturing`;
 * it is confirmed on its own only with no flags, every line Sure and a level that allows it, otherwise it needs a
 * person (Review). A forwarded copy is a duplicate; a later version supersedes it. server/quotes is the only writer.
 */
export type { SupplierQuoteStatus } from './labels'
export const SUPPLIER_QUOTE_WORD = SUPPLIER_QUOTE_STATUS_WORD

export interface SupplierQuoteTransitionContext {
  /** No open exception and no flag on the capture. */
  noFlags?: boolean
  /** Every line Sure (capture.rules.autoConfirmRequireAllSure). */
  allSure?: boolean
  /** The capture action's level is Do and tell or above. */
  levelAllowsAuto?: boolean
  /** A person confirms (Review, board 142). */
  actorIsPerson?: boolean
  /** Every exception on the quote is resolved. */
  exceptionsResolved?: boolean
}

type Guard = (c: SupplierQuoteTransitionContext) => string | null

const RULES: ReadonlyArray<{
  from: readonly SupplierQuoteStatus[]
  to: SupplierQuoteStatus
  guard?: Guard
}> = [
  {
    from: ['capturing'],
    to: 'confirmed',
    guard: (c) =>
      c.actorIsPerson
        ? c.exceptionsResolved === false
          ? 'Exceptions are still open'
          : null
        : !c.noFlags
          ? 'The capture has flags; a person confirms it'
          : !c.allSure
            ? 'Not every line is Sure; a person confirms it'
            : !c.levelAllowsAuto
              ? 'The capture level asks a person first'
              : null,
  },
  { from: ['capturing'], to: 'needs_review' },
  { from: ['capturing'], to: 'duplicate' },
  { from: ['capturing'], to: 'rejected' },
  {
    from: ['needs_review'],
    to: 'confirmed',
    guard: (c) =>
      !c.actorIsPerson
        ? 'A quote that needed review is confirmed by a person'
        : c.exceptionsResolved === false
          ? 'Exceptions are still open'
          : null,
  },
  { from: ['needs_review'], to: 'rejected' },
  { from: ['confirmed', 'needs_review'], to: 'superseded' },
]

const BY_EDGE = new Map<string, Guard | undefined>()
for (const r of RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r.guard)

export function supplierQuoteEdges(): ReadonlyArray<
  readonly [SupplierQuoteStatus, SupplierQuoteStatus]
> {
  return [...BY_EDGE.keys()].map((k) => k.split('>') as [SupplierQuoteStatus, SupplierQuoteStatus])
}

export function canTransitionSupplierQuote(
  from: SupplierQuoteStatus,
  to: SupplierQuoteStatus,
  ctx: SupplierQuoteTransitionContext = {}
): TransitionCheck {
  if (!BY_EDGE.has(`${from}>${to}`))
    return from === to
      ? { ok: false, reason: `It is already ${SUPPLIER_QUOTE_WORD[to]}` }
      : {
          ok: false,
          reason: `${SUPPLIER_QUOTE_WORD[from]} cannot move to ${SUPPLIER_QUOTE_WORD[to]}`,
        }
  const reason = BY_EDGE.get(`${from}>${to}`)?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function transitionSupplierQuote(
  from: SupplierQuoteStatus,
  to: SupplierQuoteStatus,
  ctx: SupplierQuoteTransitionContext = {}
): ActivityEventDraft {
  const c = canTransitionSupplierQuote(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return { kind: 'status', field: 'status', before: from, after: to }
}

/** The auto-confirm rule of #17, in one place. */
export function canAutoConfirm(
  c: Pick<SupplierQuoteTransitionContext, 'noFlags' | 'allSure' | 'levelAllowsAuto'>
): boolean {
  return canTransitionSupplierQuote('capturing', 'confirmed', { ...c, actorIsPerson: false }).ok
}
