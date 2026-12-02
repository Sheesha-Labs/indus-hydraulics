import {
  compare,
  parseDecimal,
  round,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from '../money/decimal'
import type { RoundingRule } from './settings'

/**
 * Commercial rounding of a unit sell price (C13; board 154 "Round: up to 5"). A rule rounds UP to a multiple of
 * its step, with a larger step above a threshold (AED: up to 5; up to 10 above 5,000). A currency without a rule,
 * or a rule whose step is 0.01, prints at 2 dp half-up and nothing more. Rules come from Settings
 * (`pricing.defaults.rounding`) or the client profile's own rule; never from code.
 */
export type RoundingApplied = `up_to_${string}` | '2dp'

export interface Rounded {
  value: DecimalString
  applied: RoundingApplied
  from: DecimalString
}

const CENT = parseDecimal('0.01')

function numToFixed(n: number): Fixed {
  return parseDecimal(String(n))
}

/** The step this rule uses for `amount`, as a fixed decimal. */
export function stepFor(amount: DecimalString, rule: RoundingRule | null | undefined): Fixed {
  if (!rule) return CENT
  const above =
    rule.stepAbove !== undefined &&
    rule.threshold !== undefined &&
    compare(amount, numToFixed(rule.threshold)) > 0
  return numToFixed(above ? rule.stepAbove! : rule.step)
}

function stepLabel(step: Fixed): string {
  return toDecimalString(step).replace(/\.?0+$/, '')
}

/** The rule for a currency: the client's own first, then Settings; none means 2 dp. */
export function ruleFor(
  currency: string,
  settings: Record<string, RoundingRule | undefined> | null | undefined,
  clientRule?: RoundingRule | null
): RoundingRule | null {
  return clientRule ?? settings?.[currency] ?? null
}

export function roundSell(amount: DecimalString, rule: RoundingRule | null | undefined): Rounded {
  const from = toDecimalString(amount)
  const step = stepFor(amount, rule)
  if (step <= CENT) return { value: toDecimalString(round(amount, 2), 2), applied: '2dp', from }
  const v = parseDecimal(amount)
  const q = v / step
  const up = q * step === v ? v : (v < 0n ? q : q + 1n) * step
  return { value: toDecimalString(up, 2), applied: `up_to_${stepLabel(step)}`, from }
}

/** "up to AED 5; AED 10 above 5,000" — the rounding note on board 154, from the rule itself. */
export function roundingNote(currency: string, rule: RoundingRule | null | undefined): string {
  if (!rule || rule.step <= 0.01) return `${currency} prices at 2 decimals, no rounding`
  const base = `up to ${currency} ${rule.step.toLocaleString('en-US')}`
  return rule.stepAbove && rule.threshold
    ? `${base}; ${currency} ${rule.stepAbove.toLocaleString('en-US')} above ${rule.threshold.toLocaleString('en-US')}`
    : base
}
