import { amountAtRate, amountOverRate } from '../fx/rate-decimal'
import { add, compare, div, mul, sub, toDecimalString, type DecimalString } from '../money/decimal'

/**
 * Board 198 · client changes or cancels (S28-T04). Pure: what the client is charged under the terms clause, and
 * what each supplier line allows. The clause percentage comes from the client's terms preset (database), never from
 * code; the order's locked FX converts Indus's cost into the order currency.
 */
export type ChargePolicy = 'per_terms' | 'cost_only' | 'waive'

export interface CancellationChargeInput {
  cancelledValue: DecimalString
  currency: string
  /** The preset's cancellation clause percentage; null when the client's terms have no such clause. */
  clausePct: number | null
  costToIndusAed: DecimalString
  /** AED per unit of the order currency (the order's locked rate). */
  fxAedPerUnit: DecimalString
  policy: ChargePolicy
}

export interface CancellationCharge {
  chargeAmount: DecimalString
  chargeCurrency: string
  costInOrderCurrency: DecimalString
  /** The amount at the clause percentage (null without a clause). */
  perTermsAmount: DecimalString | null
  /** Why per_terms cannot be chosen, or null. */
  perTermsBlocked: string | null
}

export function cancellationCharge(i: CancellationChargeInput): CancellationCharge {
  const perTerms =
    i.clausePct == null
      ? null
      : toDecimalString(div(mul(i.cancelledValue, String(i.clausePct)), '100'), 4)
  const cost =
    Number(i.fxAedPerUnit) > 0
      ? amountOverRate(i.costToIndusAed, i.fxAedPerUnit)
      : toDecimalString(i.costToIndusAed, 4)
  const blocked = i.clausePct == null ? 'No cancellation clause in this client’s terms' : null
  if (i.policy === 'per_terms' && blocked) throw new RangeError(blocked)
  const charge =
    i.policy === 'per_terms' ? perTerms! : i.policy === 'cost_only' ? cost : toDecimalString('0', 4)
  return {
    chargeAmount: charge,
    chargeCurrency: i.currency,
    costInOrderCurrency: cost,
    perTermsAmount: perTerms,
    perTermsBlocked: blocked,
  }
}

/** The clause percentage: a `*_pct` variable on the clause (preset values first), else the first "N%" in its text. */
export function clausePercent(
  body: string,
  variables: Record<string, unknown>,
  presetValues: Record<string, unknown> = {}
): number | null {
  for (const src of [presetValues, variables])
    for (const [k, v] of Object.entries(src))
      if (k.endsWith('_pct') && typeof v === 'number' && v >= 0 && v <= 100) return v
  const m = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(body)
  return m ? Number(m[1]) : null
}

export type CanChange = 'yes' | 'yes_with_fee' | 'no_in_production' | 'unknown' | 'shipped'

export interface ChangeLineInput {
  key: string
  /** The supplier PO's status. */
  poStatus: string
  /** What the supplier answered, when asked: null until they do. */
  answer: { canCancel: boolean; feePct: number | null } | null
  /** The cancelled share of the supplier line, in the supplier's currency. */
  supplierAmount: DecimalString
  supplierCurrency: string
  /** AED per unit of the supplier currency (the PO's locked rate). */
  fxAedPerUnit: DecimalString
}

export interface ChangeLineImpact {
  key: string
  canChange: CanChange
  /** "Yes · not yet made", "Yes · 15% restocking", "No · in production", "Not known · ask", "Shipped" */
  label: string
  feeAmount: DecimalString | null
  feeCurrency: string
  /** null when not known yet. */
  costToIndusAed: DecimalString | null
}

const NOT_SENT = ['draft', 'awaiting_approval', 'approved']
const IN_PRODUCTION = ['in_production', 'ready', 'inspected']
const SHIPPED = ['shipped', 'delivered', 'invoiced', 'closed']

export function changeImpact(lines: readonly ChangeLineInput[]): {
  lines: ChangeLineImpact[]
  costToIndusAed: DecimalString | null
} {
  const out = lines.map((l): ChangeLineImpact => {
    const aed = (v: DecimalString) => amountAtRate(v, l.fxAedPerUnit)
    const base = { key: l.key, feeCurrency: l.supplierCurrency }
    if (SHIPPED.includes(l.poStatus))
      return {
        ...base,
        canChange: 'shipped',
        label: 'Shipped · use a return and claim',
        feeAmount: null,
        costToIndusAed: aed(l.supplierAmount),
      }
    if (l.answer && !l.answer.canCancel)
      return {
        ...base,
        canChange: 'no_in_production',
        label: 'No · in production',
        feeAmount: l.supplierAmount,
        costToIndusAed: aed(l.supplierAmount),
      }
    if (l.answer?.feePct) {
      const fee = toDecimalString(div(mul(l.supplierAmount, String(l.answer.feePct)), '100'), 4)
      return {
        ...base,
        canChange: 'yes_with_fee',
        label: `Yes · ${l.answer.feePct}% restocking`,
        feeAmount: fee,
        costToIndusAed: aed(fee),
      }
    }
    if (l.answer || NOT_SENT.includes(l.poStatus))
      return {
        ...base,
        canChange: 'yes',
        label: l.answer ? 'Yes · no charge' : 'Yes · not yet ordered',
        feeAmount: '0.0000',
        costToIndusAed: '0.0000',
      }
    if (IN_PRODUCTION.includes(l.poStatus))
      return {
        ...base,
        canChange: 'no_in_production',
        label: 'No · in production',
        feeAmount: l.supplierAmount,
        costToIndusAed: aed(l.supplierAmount),
      }
    return {
      ...base,
      canChange: 'unknown',
      label: 'Not known · ask the supplier',
      feeAmount: null,
      costToIndusAed: null,
    }
  })
  let total: DecimalString | null = '0'
  for (const l of out)
    total =
      total != null && l.costToIndusAed != null
        ? toDecimalString(add(total, l.costToIndusAed), 4)
        : null
  return { lines: out, costToIndusAed: total }
}

/** The order total after a cancellation (never below zero). */
export function revisedOrderTotal(total: DecimalString, cancelled: DecimalString): DecimalString {
  const left = sub(total, cancelled)
  return toDecimalString(compare(left, '0') < 0 ? '0' : left, 4)
}
