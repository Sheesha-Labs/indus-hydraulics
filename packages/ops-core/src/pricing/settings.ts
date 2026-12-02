import { z } from 'zod'

/**
 * The commercial thresholds of Pricing (C12, C13, board 155, board 161) are data: Settings `pricing.defaults`
 * (margin, floor, hard minimum, AED rounding, price guard), `pricing.guard` (last-price band), `fx`
 * (repriceThresholdPct) and the client profile's own rounding rule, all seeded awaiting the Owner's sign-off.
 * Code holds the shapes and the conversion, never the values. The registry (apps/ops settings) validates the
 * stored JSON with these shapes.
 */
export const roundingRuleSchema = z.object({
  /** Round UP to a multiple of `step` (0.01 = plain 2 dp half-up, no commercial rounding). */
  step: z.number().positive(),
  /** The step above `threshold` (AED 10 above AED 5,000). */
  stepAbove: z.number().positive().optional(),
  threshold: z.number().positive().optional(),
})
export type RoundingRule = z.infer<typeof roundingRuleSchema>

/** `pricing.defaults` as stored (S00 seed). */
export interface PricingDefaults {
  marginPct: number
  floorPct: number
  hardMinPct: number
  rounding: { stepAed: number; above: { thresholdAed: number; stepAed: number } }
  priceGuardPct: number
}

/** The AED rule from `pricing.defaults.rounding`. */
export function aedRoundingRule(d: Pick<PricingDefaults, 'rounding'>): RoundingRule {
  return {
    step: d.rounding.stepAed,
    stepAbove: d.rounding.above.stepAed,
    threshold: d.rounding.above.thresholdAed,
  }
}

/** A client profile's stored rule, or null when absent or malformed (then Settings applies). */
export function parseClientRounding(v: unknown): RoundingRule | null {
  const r = roundingRuleSchema.safeParse(v)
  return r.success ? r.data : null
}
