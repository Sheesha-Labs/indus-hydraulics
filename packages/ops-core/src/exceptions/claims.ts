import { amountAtRate } from '../fx/rate-decimal'
import { add, compare, sub, toDecimalString, type DecimalString } from '../money/decimal'

/**
 * Board 199 · claims (S28-T05). Pure: the claim number, the net cost to the deal and whether the insurer is worth
 * claiming from. Every amount is computed here; nothing is read from a model.
 */

/** "CL-<order short ref>-<nn>": SO-2402 → CL-2402-01. */
export function claimNumber(orderRef: string, n: number): string {
  const short = orderRef.replace(/^SO-/, '').replace(/[^0-9A-Za-z]/g, '')
  return `CL-${short}-${String(n).padStart(2, '0')}`
}

export interface ClaimMoney {
  amount: DecimalString
  currency: string
}

/**
 * The net cost to the deal in AED: what putting it right costs (replacement or repair) less what is recovered from
 * the forwarder, insurer or supplier, plus any excess Indus bears. Never below zero only when recoveries exceed the
 * cost: a gain is reported as a negative cost.
 */
export function claimNetCost(i: {
  cost: ClaimMoney | null
  recoveries: readonly ClaimMoney[]
  excessAed: DecimalString | null
  /** AED per unit, by currency. */
  fx: Readonly<Record<string, DecimalString>>
}): { netAed: DecimalString; missingFx: string[] } {
  const missing = new Set<string>()
  const aed = (m: ClaimMoney) => {
    if (m.currency === 'AED') return m.amount
    const r = i.fx[m.currency]
    if (!r) {
      missing.add(m.currency)
      return '0'
    }
    return amountAtRate(m.amount, r)
  }
  let net = i.cost ? aed(i.cost) : '0'
  for (const r of i.recoveries) net = toDecimalString(sub(net, aed(r)), 4)
  if (i.excessAed) net = toDecimalString(add(net, i.excessAed), 4)
  return { netAed: toDecimalString(net, 4), missingFx: [...missing] }
}

/** The insurer option is disabled when the excess is at least the loss ("Excess AED 1,000 is more than the loss"). */
export function insurerBlocked(
  lossAed: DecimalString | null,
  excessAed: number | null
): string | null {
  if (excessAed == null || lossAed == null) return null
  return compare(String(excessAed), lossAed) >= 0
    ? `Excess AED ${excessAed.toLocaleString('en-US')} is more than the loss`
    : null
}
