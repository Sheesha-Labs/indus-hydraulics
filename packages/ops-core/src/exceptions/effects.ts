import {
  addWorkingDays,
  workingDaysBetween,
  type CalendarDate,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'
import { dateKey } from '../calendar/zoned'
import {
  compare,
  div,
  mul,
  sub,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from '../money/decimal'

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

const toDate = (key: string): CalendarDate => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return { year: y, month: m, day: d }
}

export interface DateEffectInput {
  /** YYYY-MM-DD: the supplier's rework plan. */
  reworkReadyBy: string
  /** Working days from "rework ready" to the re-inspection (settings exceptions.reinspectionLeadWorkingDays). */
  reinspectionLeadDays: number
  /** Working days from release to the client's date (freight, the original plan's gap). */
  freightLeadDays: number
  /** YYYY-MM-DD: the date the client was promised. */
  originalClientDate: string
  calendar: { country: string; holidays: readonly HolidayRow[]; weekends: WeekendTable }
}

export interface DateEffect {
  /** The re-inspection, and the new ready date (goods are released at it). */
  newReadyDate: string
  /** The client's new date: never earlier than promised. */
  newClientDate: string
  /** Working days late against the original client date; 0 when the client date is not affected. */
  slipWorkingDays: number
}

/**
 * Board 196: what a failed inspection does to the client's date. The re-inspection lands `reinspectionLeadDays`
 * working days after the rework is ready; freight takes `freightLeadDays` working days from there; the client's
 * date moves only if that is later than promised.
 */
export function dateEffect(i: DateEffectInput): DateEffect {
  const { country, holidays, weekends } = i.calendar
  const ready = addWorkingDays(
    toDate(i.reworkReadyBy),
    i.reinspectionLeadDays,
    country,
    holidays,
    weekends
  )
  const arrives = addWorkingDays(ready, i.freightLeadDays, country, holidays, weekends)
  const original = toDate(i.originalClientDate)
  const late = dateKey(arrives) > dateKey(original)
  const client = late ? arrives : original
  return {
    newReadyDate: dateKey(ready),
    newClientDate: dateKey(client),
    slipWorkingDays: late ? workingDaysBetween(original, client, country, holidays, weekends) : 0,
  }
}

export type DefectParty = 'supplier' | 'indus' | 'client' | 'unknown'
export type ReinspectionCostOption = 'charge_supplier' | 'indus_absorbs'

/**
 * Board 196: the cost option offered first. The supplier pays when the defect is theirs and the policy says so
 * (settings exceptions.reinspectionCostDefault, P20); otherwise Indus absorbs it and the Owner may still choose.
 */
export function reinspectionCostAllocation(i: {
  defectParty: DefectParty
  policy: ReinspectionCostOption
}): ReinspectionCostOption {
  return i.defectParty === 'supplier' && i.policy === 'charge_supplier'
    ? 'charge_supplier'
    : 'indus_absorbs'
}

/**
 * The balance of a supplier PO (S27 payment preparation, S28 board 196): the PO total less the advance payments and
 * the agreed deductions; never below zero.
 */
export function balanceAfterDeductions(i: {
  total: DecimalString
  advances: readonly DecimalString[]
  deductions: readonly DecimalString[]
}): DecimalString {
  let left: Fixed | DecimalString = i.total
  for (const a of [...i.advances, ...i.deductions]) left = sub(left, a)
  return compare(left, '0') < 0 ? toDecimalString('0', 4) : toDecimalString(left, 4)
}
