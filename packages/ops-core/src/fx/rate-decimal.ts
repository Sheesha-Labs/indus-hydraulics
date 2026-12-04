/**
 * FX rates are numeric(20,10) (AED per unit): money's 4-place decimal is too coarse for JPY (0.0241200000). Exact
 * string arithmetic at 10 places, for rates only.
 */
const SCALE = 10
const UNIT = 10n ** BigInt(SCALE)
const RE = /^([+-])?(\d+)(?:\.(\d+))?$/

export function rateToFixed(v: string): bigint {
  const m = RE.exec(v.trim())
  if (!m) throw new RangeError(`not a decimal: "${v}"`)
  const [, sign, whole = '0', frac = ''] = m
  const n = BigInt(whole) * UNIT + BigInt(frac.slice(0, SCALE).padEnd(SCALE, '0'))
  return sign === '-' ? -n : n
}

export function rateToString(n: bigint): string {
  const neg = n < 0n
  const a = neg ? -n : n
  const s = `${a / UNIT}.${(a % UNIT).toString().padStart(SCALE, '0')}`
  return neg ? `-${s}` : s
}

/** a ÷ b at 10 places, half away from zero. */
export function rateDiv(a: string, b: string): string {
  const d = rateToFixed(b)
  if (d === 0n) throw new RangeError('division by zero')
  const n = rateToFixed(a) * UNIT
  const q = ((n < 0n ? -n : n) * 2n + (d < 0n ? -d : d)) / (2n * (d < 0n ? -d : d))
  return rateToString(n < 0n !== d < 0n ? -q : q)
}

/** Trailing zeros off for display: "0.0241200000" → "0.02412", "3.6725000000" → "3.6725". */
export function rateTrim(v: string): string {
  return v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v
}

const AMOUNT_UNIT = 10n ** 4n
const RATE_UNIT = 10n ** 10n
const round = (n: bigint, d: bigint) => {
  const neg = n < 0n
  const q = ((neg ? -n : n) * 2n + d) / (2n * d)
  return neg ? -q : q
}
const amountFixed = (v: string) => rateToFixed(v) / 10n ** 6n
const amountString = (n: bigint) => {
  const neg = n < 0n
  const a = neg ? -n : n
  return `${neg ? '-' : ''}${a / AMOUNT_UNIT}.${(a % AMOUNT_UNIT).toString().padStart(4, '0')}`
}

/** An amount (4 places) times a rate (10 places), to 4 places, half away from zero (S28: AED from a currency). */
export function amountAtRate(amount: string, rate: string): string {
  return amountString(round(amountFixed(amount) * rateToFixed(rate), RATE_UNIT))
}

/** An amount (4 places) divided by a rate (10 places), to 4 places (S28: a currency from AED). */
export function amountOverRate(amount: string, rate: string): string {
  const r = rateToFixed(rate)
  if (r === 0n) throw new RangeError('division by a zero rate')
  return amountString(round(amountFixed(amount) * RATE_UNIT, r))
}
