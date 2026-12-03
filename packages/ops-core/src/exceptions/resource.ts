import {
  addWorkingDays,
  nextWorkingDay,
  workingDaysBetween,
  type CalendarDate,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'
import { dateKey } from '../calendar/zoned'
import { add, compare, div, mul, toDecimalString, type DecimalString } from '../money/decimal'
import { marginPct } from './effects'

/**
 * Board 197 · supplier can't deliver (S28-T03): the ways out, ranked, each with its margin and client-date effect.
 * Pure: the caller passes totals in one currency (the order's), the alternatives already landed (locked FX, S16),
 * and the working calendar.
 *
 *   wait              the same supplier's replacement: its lead from today, its landed cost
 *   resource          the best alternative: lowest landed, then shortest lead
 *   partial           the alternative's available quantity now, the rest later from the same supplier (split
 *                     delivery); margin quantity-weighted
 *   accept_new_price  only on a price change: the new landed cost, the date unchanged
 *
 * Suggested: the smallest client-date slip whose margin is at least the hard minimum (ties: the higher margin).
 * Below the floor the option is marked and needs the Owner's reason (C12).
 */
export type SupplierIssueTrigger = 'cancelled' | 'silent' | 'price_change'
export type ResourceOptionKey = 'wait' | 'resource' | 'partial' | 'accept_new_price'
export type ResourceFlag =
  'quote_lapsed' | 'supplier_not_approved' | 'below_floor' | 'below_minimum' | 'split_delivery'

export interface ResourceAlternative {
  key: string
  label: string
  /** Landed cost of the full affected quantity, in the order's currency. */
  landedTotal: DecimalString
  leadWeeks: number
  /** Quantity the alternative can supply now (null = all of it). */
  qtyAvailable: number | null
  /** YYYY-MM-DD */
  quoteValidUntil: string | null
  approved: boolean
}

export interface ResourceOptionsInput {
  trigger: SupplierIssueTrigger
  qty: number
  sellTotal: DecimalString
  /** null when no landed cost is stored: margins are then unknown. */
  currentLandedTotal: DecimalString | null
  /** YYYY-MM-DD */
  today: string
  /** YYYY-MM-DD: the date promised to the client. */
  clientDate: string
  /** Working days from goods ready to the client's date (freight and paperwork). */
  freightLeadDays: number
  sameSupplier: { leadWeeks: number; landedTotal: DecimalString | null } | null
  /** A price change: the landed cost at the new price (null when unknown). */
  newPrice: { landedTotal: DecimalString | null } | null
  alternatives: readonly ResourceAlternative[]
  advancePaid: boolean
  floorPct: number
  hardMinPct: number
  calendar: { country: string; holidays: readonly HolidayRow[]; weekends: WeekendTable }
}

export interface ResourceOption {
  key: ResourceOptionKey
  alternativeKey: string | null
  title: string
  sub: string
  marginBeforePct: string | null
  marginAfterPct: string | null
  clientDateAfter: string
  slipWorkingDays: number
  /** Calendar weeks late, rounded (the "+1 wk" on the card); 0 when on time. */
  slipWeeks: number
  /** Cancelling with this supplier puts an advance already paid at risk (a refund request follows). */
  advanceAtRisk: boolean
  flags: ResourceFlag[]
  suggested: boolean
}

const toDate = (key: string): CalendarDate => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return { year: y, month: m, day: d }
}
const plusDays = (key: string, days: number) => {
  const t = Date.parse(`${key}T00:00:00Z`) + days * 86_400_000
  return new Date(t).toISOString().slice(0, 10)
}
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

function arrival(i: ResourceOptionsInput, leadWeeks: number) {
  const { country, holidays, weekends } = i.calendar
  const ready = nextWorkingDay(
    toDate(plusDays(i.today, Math.round(leadWeeks * 7))),
    country,
    holidays,
    weekends
  )
  const arrives = addWorkingDays(ready, i.freightLeadDays, country, holidays, weekends)
  const late = dateKey(arrives) > i.clientDate
  const after = late ? dateKey(arrives) : i.clientDate
  return {
    clientDateAfter: after,
    slipWorkingDays: late
      ? workingDaysBetween(toDate(i.clientDate), arrives, country, holidays, weekends)
      : 0,
    slipWeeks: late ? Math.max(1, Math.round(daysBetween(i.clientDate, after) / 7)) : 0,
  }
}

function marginFlags(m: string | null, i: ResourceOptionsInput): ResourceFlag[] {
  if (m == null) return []
  if (Number(m) < i.hardMinPct) return ['below_minimum', 'below_floor']
  if (Number(m) < i.floorPct) return ['below_floor']
  return []
}

function altFlags(a: ResourceAlternative, today: string): ResourceFlag[] {
  const f: ResourceFlag[] = []
  if (a.quoteValidUntil && a.quoteValidUntil < today) f.push('quote_lapsed')
  if (!a.approved) f.push('supplier_not_approved')
  return f
}

const weeks = (n: number) => `${n} week${n === 1 ? '' : 's'}`

export function resourceOptions(i: ResourceOptionsInput): ResourceOption[] {
  const margin = (landed: DecimalString | null) =>
    landed == null ? null : marginPct(i.sellTotal, landed)
  const before = margin(i.currentLandedTotal)
  const out: ResourceOption[] = []
  if (i.sameSupplier) {
    const m = margin(i.sameSupplier.landedTotal)
    out.push({
      key: 'wait',
      alternativeKey: null,
      title: 'Wait',
      sub: `Same supplier’s replacement, ${weeks(i.sameSupplier.leadWeeks)}`,
      marginBeforePct: before,
      marginAfterPct: m,
      ...arrival(i, i.sameSupplier.leadWeeks),
      advanceAtRisk: false,
      flags: marginFlags(m, i),
      suggested: false,
    })
  }
  const best = [...i.alternatives].sort(
    (a, b) => compare(a.landedTotal, b.landedTotal) || a.leadWeeks - b.leadWeeks
  )[0]
  if (best) {
    const m = margin(best.landedTotal)
    out.push({
      key: 'resource',
      alternativeKey: best.key,
      title: 'Re-source',
      sub: `${best.label}, ${weeks(best.leadWeeks)}`,
      marginBeforePct: before,
      marginAfterPct: m,
      ...arrival(i, best.leadWeeks),
      advanceAtRisk: i.advancePaid,
      flags: [...marginFlags(m, i), ...altFlags(best, i.today)],
      suggested: false,
    })
    const now = best.qtyAvailable
    if (i.sameSupplier && now != null && now > 0 && now < i.qty) {
      const later = i.sameSupplier.landedTotal
      const m =
        later == null
          ? null
          : margin(
              toDecimalString(
                add(
                  mul(best.landedTotal, div(String(now), String(i.qty))),
                  mul(later, div(String(i.qty - now), String(i.qty)))
                )
              )
            )
      out.push({
        key: 'partial',
        alternativeKey: best.key,
        title: 'Partial',
        sub: `${now} now from ${best.label}, ${i.qty - now} later from the same supplier`,
        marginBeforePct: before,
        marginAfterPct: m,
        ...arrival(i, i.sameSupplier.leadWeeks),
        advanceAtRisk: false,
        flags: [...marginFlags(m, i), ...altFlags(best, i.today), 'split_delivery'],
        suggested: false,
      })
    }
  }
  if (i.trigger === 'price_change' && i.newPrice) {
    const m = margin(i.newPrice.landedTotal)
    out.push({
      key: 'accept_new_price',
      alternativeKey: null,
      title: 'Accept new price',
      sub: 'Same supplier, same date, the new price',
      marginBeforePct: before,
      marginAfterPct: m,
      clientDateAfter: i.clientDate,
      slipWorkingDays: 0,
      slipWeeks: 0,
      advanceAtRisk: false,
      flags: marginFlags(m, i),
      suggested: false,
    })
  }
  const eligible = out.filter(
    (o) => o.marginAfterPct == null || Number(o.marginAfterPct) >= i.hardMinPct
  )
  const pick = [...eligible].sort(
    (a, b) =>
      a.slipWorkingDays - b.slipWorkingDays ||
      Number(b.marginAfterPct ?? 0) - Number(a.marginAfterPct ?? 0)
  )[0]
  if (pick) pick.suggested = true
  return out
}

/** "Margin 20% → 13% · client date +1 wk" (the option's effect line). */
export function resourceEffectLine(o: ResourceOption): string {
  const m =
    o.marginBeforePct != null && o.marginAfterPct != null
      ? `Margin ${Number(o.marginBeforePct).toFixed(0)}% → ${Number(o.marginAfterPct).toFixed(0)}%`
      : 'Margin unknown'
  const d = o.flags.includes('split_delivery')
    ? 'split delivery'
    : o.slipWeeks
      ? `client date +${o.slipWeeks} wk`
      : 'client date on time'
  return `${m} · ${d}`
}
