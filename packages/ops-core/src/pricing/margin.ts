import {
  compare,
  div,
  mul,
  sub,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from '../money/decimal'

/**
 * Margin is ON SELL everywhere (C38; board 154's "landed × (1 + margin)" wording is superseded by board 107's
 * reconciliation): sell = landed / (1 − margin), margin = (sell − landed) / sell, markup = (sell − landed) / landed.
 * Fixed-point at 4 dp; percentages are plain numbers of percent ("15.4439" = 15.4439%).
 */
const HUNDRED = '100'

/** sell = landed / (1 − m%), 4 dp. A margin of 100% or more has no price. */
export function sellFromMargin(landed: DecimalString, marginPct: DecimalString): DecimalString {
  const keep = sub(HUNDRED, marginPct)
  if (compare(keep, '0') <= 0) throw new RangeError('margin must be below 100%')
  return toDecimalString(div(mul(landed, HUNDRED), keep))
}

/** (sell − landed) / sell, in percent at 4 dp. */
export function marginOf(
  sell: DecimalString | Fixed,
  landed: DecimalString | Fixed
): DecimalString {
  if (compare(sell, '0') <= 0) throw new RangeError('sell must be positive')
  return toDecimalString(div(mul(sub(sell, landed), HUNDRED), sell))
}

/** (sell − landed) / landed, in percent at 4 dp. */
export function markupOf(
  sell: DecimalString | Fixed,
  landed: DecimalString | Fixed
): DecimalString {
  if (compare(landed, '0') <= 0) throw new RangeError('landed must be positive')
  return toDecimalString(div(mul(sub(sell, landed), HUNDRED), landed))
}

/** "15.4439" → "15.4"; the way Pricing prints a percentage (1 dp, trailing ".0" dropped). */
export function pctLabel(pct: DecimalString, dp = 1): string {
  const s = toDecimalString(pct, dp)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}
