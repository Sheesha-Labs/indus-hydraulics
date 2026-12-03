import { compare, div, mul, sub, toDecimalString, type DecimalString } from '../money/decimal'

/** S28: what a decision on an order exception does to the margin, the client's date and Indus's cost. */
export interface ExceptionEffects {
  marginBeforePct: string | null
  marginAfterPct: string | null
  clientDateBefore: string | null
  clientDateAfter: string | null
  costToIndusAed: string
  chargeToClient: string | null
  currency: string
}

/** Margin on sell (C38): (sell − landed) / sell, as a percentage to one place; null without a sell. */
export function marginPct(sellAed: DecimalString, landedAed: DecimalString): string | null {
  if (compare(sellAed, '0') <= 0) return null
  return toDecimalString(mul(div(sub(sellAed, landedAed), sellAed), '100'), 1)
}
