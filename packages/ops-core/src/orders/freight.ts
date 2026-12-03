import {
  add,
  compare,
  div,
  mul,
  parseDecimal,
  sub,
  toDecimalString,
  type Fixed,
} from '../money/decimal'
import { rateDiv, rateToFixed } from '../fx/rate-decimal'

/**
 * Freight quote comparison (S25-T04, board 43; ADR-18, C12, C38). Pure, exact decimals, no floats:
 *   amountUsd      the quote at the CBUAE rate of its date (AED per quote unit), through AED into USD;
 *   added          each missing component (pick-up, export clearance, insurance, UAE customs, delivery): insurance
 *                  at freight.missingInsurancePct of the cargo value; the others from a lane rate card, else
 *                  "not priced" (the quote is then incomplete);
 *   comparableUsd  amountUsd plus every priced addition.
 * Arrival against the client's date, the freight budget (the estimate's freight, else 4% of supplier cost), the
 * margin after freight against the 12% floor, and the recommendation follow.
 */
export const FREIGHT_COMPONENTS = [
  'pickup',
  'exportClearance',
  'insurance',
  'uaeCustoms',
  'delivery',
] as const
export type FreightComponent = (typeof FREIGHT_COMPONENTS)[number]
export type FreightIncludes = Partial<Record<FreightComponent, boolean | null>>

/** P E I C D (board 43 footnote). */
export const FREIGHT_COMPONENT_LETTER: Record<FreightComponent, string> = {
  pickup: 'P',
  exportClearance: 'E',
  insurance: 'I',
  uaeCustoms: 'C',
  delivery: 'D',
}

export interface FreightRate {
  /** AED per `quoteUnit` units of the currency (JPY is quoted per 100). */
  aedPerUnit: string
  quoteUnit: number
}

export interface NormaliseInput {
  amount: string
  currency: string
  /** The rate of the quote's currency on its date; null when the quote is in AED. */
  rate: FreightRate | null
  /** AED per USD on the same date. */
  usdAedPerUnit: string
  includes: FreightIncludes
  cargoValueUsd: string | null
  /** Percent, e.g. "0.3". */
  insurancePct: string
  /** USD per component on this lane, when a rate card exists. */
  componentRates?: Partial<Record<FreightComponent, string>>
}

export interface AddedComponent {
  component: FreightComponent
  usd: string | null
  basis: 'default_pct' | 'rate_card' | 'not_priced'
}

export interface NormalisedFreight {
  amountUsd: string
  usdPerUnit: string
  added: AddedComponent[]
  comparableUsd: string
  incomplete: boolean
}

const TEN10 = 10n ** 10n
/** amount (4 dp) × rate (10 dp), half away from zero, back to 4 dp. */
function mulRate(amount: string, rate: string): Fixed {
  const n = parseDecimal(amount) * rateToFixed(rate)
  const neg = n < 0n
  const q = ((neg ? -n : n) * 2n + TEN10) / (2n * TEN10)
  return neg ? -q : q
}

/** USD per unit of the quote's currency, at 10 places. */
export function usdPerUnit(
  currency: string,
  rate: FreightRate | null,
  usdAedPerUnit: string
): string {
  if (currency === 'USD') return '1.0000000000'
  if (currency === 'AED' || !rate) return rateDiv('1', usdAedPerUnit)
  return rateDiv(rateDiv(rate.aedPerUnit, String(rate.quoteUnit)), usdAedPerUnit)
}

export function normaliseFreightQuote(i: NormaliseInput): NormalisedFreight {
  const perUnit = usdPerUnit(i.currency, i.rate, i.usdAedPerUnit)
  const amountUsd = i.currency === 'USD' ? parseDecimal(i.amount) : mulRate(i.amount, perUnit)
  const added: AddedComponent[] = FREIGHT_COMPONENTS.filter((c) => i.includes[c] !== true).map(
    (component) => {
      if (component === 'insurance' && i.cargoValueUsd !== null)
        return {
          component,
          usd: toDecimalString(mul(i.cargoValueUsd, div(i.insurancePct, '100')), 2),
          basis: 'default_pct',
        }
      const card = i.componentRates?.[component]
      return card
        ? { component, usd: toDecimalString(card, 2), basis: 'rate_card' }
        : { component, usd: null, basis: 'not_priced' }
    }
  )
  const comparable = added.reduce<Fixed>((s, a) => (a.usd ? add(s, a.usd) : s), amountUsd)
  return {
    amountUsd: toDecimalString(amountUsd, 2),
    usdPerUnit: perUnit,
    added,
    comparableUsd: toDecimalString(comparable, 2),
    incomplete: added.some((a) => a.basis === 'not_priced'),
  }
}

const DAY = 86_400_000
const t = (d: string) => Date.parse(`${d}T00:00:00Z`)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** When the goods arrive (the forwarder's ETA, else ready + transit days) and the days to spare (negative = late). */
export function arrivalVsClient(i: {
  readyDate: string | null
  transitDays: number | null
  etaDate: string | null
  requiredDeliveryDate: string | null
}): { arrives: string | null; spareDays: number | null } {
  const arrives =
    i.etaDate ??
    (i.readyDate && i.transitDays !== null ? iso(t(i.readyDate) + i.transitDays * DAY) : null)
  return {
    arrives,
    spareDays:
      arrives && i.requiredDeliveryDate
        ? Math.round((t(i.requiredDeliveryDate) - t(arrives)) / DAY)
        : null,
  }
}

/** The freight budget in USD: the estimate's freight (AED), else 4% of the supplier cost (C38). */
export function freightBudget(i: {
  estimateFreightAed: string | null
  supplierCostAed: string | null
  usdAedPerUnit: string
}): { usd: string | null; basis: 'estimate' | 'fallback_4pct' | null } {
  const toUsd = (aed: Fixed) =>
    toDecimalString(mulRate(toDecimalString(aed), rateDiv('1', i.usdAedPerUnit)), 2)
  if (i.estimateFreightAed !== null && compare(i.estimateFreightAed, '0') > 0)
    return { usd: toUsd(parseDecimal(i.estimateFreightAed)), basis: 'estimate' }
  if (i.supplierCostAed !== null)
    return { usd: toUsd(mul(i.supplierCostAed, '0.04')), basis: 'fallback_4pct' }
  return { usd: null, basis: null }
}

/** Margin on sell after this freight, its change against the estimate, and the floor (12%, C12). */
export function marginAfterFreight(i: {
  revenueAed: string
  landedExFreightAed: string
  freightAed: string
  estimateMarginPct: string | null
  floorPct?: string
}): { pct: string; deltaPct: string | null; floorBreach: boolean } {
  if (compare(i.revenueAed, '0') <= 0) return { pct: '0.00', deltaPct: null, floorBreach: true }
  const profit = sub(sub(i.revenueAed, i.landedExFreightAed), i.freightAed)
  const pct = mul(div(profit, i.revenueAed), '100')
  return {
    pct: toDecimalString(pct, 2),
    deltaPct:
      i.estimateMarginPct !== null ? toDecimalString(sub(pct, i.estimateMarginPct), 2) : null,
    floorBreach: compare(pct, i.floorPct ?? '12') < 0,
  }
}

export interface FreightCandidate {
  id: string
  comparableUsd: string
  spareDays: number | null
  validUntil: string | null
  transitDays: number | null
  incomplete?: boolean
}

/** The cheapest comparable quote that is still valid and arrives on time; ties go to the shorter transit. */
export function recommendFreight(
  quotes: readonly FreightCandidate[],
  today: string
): { id: string | null; reasons: string[] } {
  const valid = quotes.filter((q) => !q.validUntil || q.validUntil >= today)
  const onTime = valid.filter((q) => q.spareDays === null || q.spareDays >= 0)
  if (!quotes.length) return { id: null, reasons: ['No quotes yet'] }
  if (!valid.length) return { id: null, reasons: ['Every quote has expired'] }
  if (!onTime.length) return { id: null, reasons: ['Every quote arrives after the client’s date'] }
  const best = [...onTime].sort(
    (a, b) =>
      compare(a.comparableUsd, b.comparableUsd) || (a.transitDays ?? 999) - (b.transitDays ?? 999)
  )[0]!
  const reasons = [
    onTime.length > 1
      ? 'Cheapest of the quotes that arrive in time'
      : 'The only quote that arrives in time and is valid',
    ...(best.spareDays !== null ? [`${best.spareDays} days spare`] : []),
    ...(best.incomplete ? ['Some components are not priced'] : []),
  ]
  return { id: best.id, reasons }
}

/** An amount (4 dp) times a 10-place rate, to 2 dp: a PO total in USD for the cargo value, freight USD in AED. */
export function convertAt(amount: string, rate: string): string {
  return toDecimalString(mulRate(amount, rate), 2)
}
