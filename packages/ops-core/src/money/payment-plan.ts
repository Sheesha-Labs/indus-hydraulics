import { compare, mul, div, round, sub, toDecimalString, type DecimalString } from './decimal'

/**
 * Which supplier payments a PO needs, and when each one's trigger is met (S27-T04, board 204; #32 is Never: the
 * Assistant prepares and checks, a person approves and pays).
 *
 *   paymentPlan    from the PO's advance % and its payment-terms text: an advance (with the PO) when the advance is
 *                  above zero, and a balance whose trigger is read from the terms ("against B/L", "after
 *                  inspection", "on delivery", "30 days after invoice"; anything else is before dispatch, the
 *                  supplier's usual "balance before shipment")
 *   triggerMetOn   the date a trigger was met from the PO's facts, or null while it is still awaited
 *
 * Pure: the amounts are decimal strings; the caller prepares the rows through server/money/payments.ts.
 */
export type PlannedTrigger =
  | 'with_po'
  | 'before_dispatch'
  | 'after_inspection'
  | 'on_bill_of_lading'
  | 'on_delivery'
  | 'days_after_invoice'

export interface PlannedPayment {
  kind: 'advance' | 'balance'
  pct: DecimalString
  amount: DecimalString
  trigger: PlannedTrigger
  triggerDay: number | null
}

const has = (text: string, re: RegExp) => re.test(text)

/** The balance trigger the terms describe (case-insensitive; the first rule that matches wins). */
export function balanceTrigger(terms: string | null | undefined): {
  trigger: PlannedTrigger
  triggerDay: number | null
} {
  const t = (terms ?? '').toLowerCase()
  const days =
    /(\d{1,3})\s*(?:calendar\s+|working\s+)?days?\s+(?:from|after|of)\s+(?:the\s+)?(?:date\s+of\s+)?(?:invoice|inv\b)/.exec(
      t
    )
  if (days) return { trigger: 'days_after_invoice', triggerDay: Number(days[1]) }
  if (
    has(t, /\b(?:b\/l|bill of lading|bl copy|awb|air ?way ?bill|copy of (?:the )?(?:b\/l|awb))\b/)
  )
    return { trigger: 'on_bill_of_lading', triggerDay: null }
  if (
    has(
      t,
      /\b(?:after|upon|on)\s+(?:the\s+)?(?:(?:tpi|third[- ]party)\s+)?inspection\b|inspection release/
    )
  )
    return { trigger: 'after_inspection', triggerDay: null }
  if (has(t, /\b(?:on|upon|after)\s+(?:the\s+)?(?:delivery|receipt of (?:the )?goods)\b/))
    return { trigger: 'on_delivery', triggerDay: null }
  return { trigger: 'before_dispatch', triggerDay: null }
}

/** The payments a PO needs: an advance when it has one, and the balance. A 100% advance has no balance. */
export function paymentPlan(po: {
  total: DecimalString
  advancePct: DecimalString | null
  paymentTerms: string | null
}): PlannedPayment[] {
  const pct = po.advancePct && compare(po.advancePct, '0') > 0 ? po.advancePct : '0'
  const capped = compare(pct, '100') > 0 ? '100' : pct
  const advance = toDecimalString(round(div(mul(po.total, capped), '100'), 2), 2)
  const out: PlannedPayment[] = []
  if (compare(capped, '0') > 0)
    out.push({
      kind: 'advance',
      pct: capped,
      amount: advance,
      trigger: 'with_po',
      triggerDay: null,
    })
  const rest = sub(po.total, advance)
  if (compare(toDecimalString(rest, 2), '0') > 0)
    out.push({
      kind: 'balance',
      pct: toDecimalString(sub('100', capped), 4),
      amount: toDecimalString(rest, 2),
      ...balanceTrigger(po.paymentTerms),
    })
  return out
}

export interface TriggerFacts {
  /** The S24 matching gate opened (the supplier's acknowledgement or proforma matched). */
  gateOpenOn: string | null
  /** The supplier confirmed the goods ready (S25 production chasing). */
  readyOn: string | null
  inspectionReleasedOn: string | null
  billOfLadingOn: string | null
  deliveredOn: string | null
  supplierInvoiceOn: string | null
  today: string
}

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The date the trigger was met, or null while it is awaited. Never a date after today. */
export function triggerMetOn(
  p: { trigger: PlannedTrigger | 'other'; triggerDay: number | null },
  f: TriggerFacts
): string | null {
  const on = (d: string | null) => (d && d.slice(0, 10) <= f.today ? d.slice(0, 10) : null)
  switch (p.trigger) {
    case 'with_po':
      return on(f.gateOpenOn)
    case 'before_dispatch':
      return on(f.readyOn)
    case 'after_inspection':
      return on(f.inspectionReleasedOn)
    case 'on_bill_of_lading':
      return on(f.billOfLadingOn)
    case 'on_delivery':
      return on(f.deliveredOn)
    case 'days_after_invoice':
      return f.supplierInvoiceOn ? on(addDays(f.supplierInvoiceOn, p.triggerDay ?? 0)) : null
    default:
      return null
  }
}
