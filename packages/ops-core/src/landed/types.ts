import type { DecimalString } from '../money/decimal'

/**
 * Landed cost to the delivery point, in AED, per unit (S16-T01, C38, ADR-18, board 149). Pure: callers pass every
 * input, including the fallback percentages from the `landed.defaults` setting and the FX rate locked on the quote
 * at capture. Inputs are stored next to the result so a figure can always be explained.
 */
export const LANDED_KINDS = [
  'freight',
  'insurance',
  'duty',
  'bank_charges',
  'inspection',
  'packing',
  'other',
] as const
export type LandedKind = (typeof LANDED_KINDS)[number]

export type LandedBasis = 'data' | 'default_pct' | 'override'

/** The schema's FreightMode values. */
export type FreightMode =
  | 'sea_lcl'
  | 'sea_fcl'
  | 'air_consolidation'
  | 'air_express'
  | 'road'
  | 'courier'
  | 'client_collection'

/** Percent values, e.g. "4" or "0.5": the `landed.defaults` setting, never constants. */
export interface LandedFallbacks {
  freightPct: DecimalString
  insurancePct: DecimalString
  dutyPct: DecimalString
  bankPct: DecimalString
}

export interface RateCard {
  id: string
  /** "forwarder rate card Oct 2026": the drawer's source text. */
  label: string
  mode: FreightMode
  ratePerKg?: DecimalString | null
  ratePerCbm?: DecimalString | null
  minCharge?: DecimalString | null
  currency: string
  /** AED per one unit of the card currency, from the same FX snapshot as the quote. */
  fxToAed: DecimalString
}

/** One line in a consolidated shipment; `self` is the line being landed. */
export interface FreightPeer {
  key: string
  qty: DecimalString
  weightKgPerUnit?: DecimalString | null
  volumeCbmPerUnit?: DecimalString | null
}

export interface ComponentOverride {
  kind: LandedKind
  amountAed: DecimalString
  /** Initials for the drawer ("Override · KB · reason"). */
  by: string
  byId?: string | undefined
  reason: string
}

/** A lesson's machine effect (board 152), e.g. air freight when the lead time is short. */
export interface LessonAssumption {
  lessonId: string
  text: string
  freightMode?: FreightMode
  whenLeadWeeksUnder?: number
  whenLeadWeeksOver?: number
}

export interface LandedInput {
  supplierUnitPrice: DecimalString
  supplierCurrency: string
  /** Locked at capture (S15); never refetched here. */
  fxRateToAed: DecimalString
  fxStale?: boolean
  incoterm?: string | null
  qty: DecimalString
  moq?: DecimalString | null
  leadWeeks?: number | null
  weightKgPerUnit?: DecimalString | null
  volumeCbmPerUnit?: DecimalString | null
  hsCode?: string | null
  /** From the hs_code row, percent. */
  dutyPct?: DecimalString | null
  freight?: {
    /** Default sea LCL; a lesson may switch it. */
    mode?: FreightMode
    rateCards?: readonly RateCard[]
    /** Lines sharing the shipment, including `self`; absent = this line alone. */
    peers?: readonly FreightPeer[]
    origin?: string | null
    destination?: string | null
  }
  insurance?: { pct?: DecimalString | null; includedBySupplier?: boolean; sourceText?: string }
  /** Per-unit bank charge from TT history (fee spread over the order). */
  bank?: { perUnitAed: DecimalString; sourceText: string } | null
  inspection?: { perVisitAed: DecimalString; unitsPerVisit: number; sourceText?: string } | null
  packing?: { aed: DecimalString; source: string } | null
  other?: readonly { aed: DecimalString; source: string }[]
  overrides?: readonly ComponentOverride[]
  lessons?: readonly LessonAssumption[]
  /** AED per one unit of the quotation currency, for the "Landed in USD" view. */
  quotationFxToAed?: DecimalString | null
}

export type LandedWarning =
  | 'missing_freight_data'
  | 'missing_hs_code'
  | 'fx_stale'
  | 'incoterm_includes_freight'
  | 'incoterm_unknown'
  | 'moq_above_qty'

export interface LandedComponentResult {
  kind: LandedKind
  basis: LandedBasis
  /** Per unit, AED, 4 dp. */
  amountAed: DecimalString
  /** Percent when the basis is a percentage (fallback, policy or duty rate). */
  pct?: DecimalString
  sourceText: string
  rateCardId?: string
  lessonId?: string
  overriddenBy?: string
  overriddenById?: string
  overrideReason?: string
}

export interface LandedResult {
  /** Per unit, AED, 4 dp. */
  convertedUnitAed: DecimalString
  components: LandedComponentResult[]
  /** Per unit, AED, 2 dp: the one rounded figure. */
  landedUnitAed: DecimalString
  /** Per unit in the quotation currency, 2 dp; null without its rate. */
  landedUnitQuote: DecimalString | null
  /** landedUnitAed × qty, 2 dp. */
  landedLineAed: DecimalString
  /** Whole-order MOQ waste, AED, 2 dp (also inside the components as "other"). */
  moqWasteAed: DecimalString
  freightMode: FreightMode | null
  warnings: LandedWarning[]
}
