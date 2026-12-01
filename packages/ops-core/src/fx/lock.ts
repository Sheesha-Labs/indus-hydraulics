import { dateKey, nextDate } from '../calendar/zoned'
import {
  isWorkingDay,
  workingDaysBetween,
  type CalendarDate,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'

/**
 * The FX lock at capture (S15-T02, ADR-18): the latest rate on or before the quote date — the Central Bank's daily
 * rate first, then the monthly back-fill, then a rate entered by hand. AED needs none. No rate, or one older than
 * `maxAgeWorkingDays` UAE working days, is stale: the capture raises an `fx_stale` exception rather than lock it.
 */
export type FxSourceKind = 'cbuae' | 'cbuae_monthly' | 'manual' | 'bank' | 'zoho'

export interface RateRow {
  id: string
  currency: string
  rateToAed: string
  /** YYYY-MM-DD */
  rateDate: string
  source: FxSourceKind
  stale?: boolean
}

export type LockPick =
  | { kind: 'none_needed'; rate: '1' }
  | { kind: 'locked'; rateId: string; rate: string; rateDate: string; source: FxSourceKind }
  | { kind: 'stale'; latest: RateRow | null; ageWorkingDays: number | null }

const PREFER: Record<FxSourceKind, number> = {
  cbuae: 0,
  cbuae_monthly: 1,
  manual: 2,
  bank: 3,
  zoho: 4,
}

const toCal = (k: string): CalendarDate => {
  const [y, m, d] = k.split('-').map(Number) as [number, number, number]
  return { year: y, month: m, day: d }
}

export function pickLockRate(
  rates: readonly RateRow[],
  q: {
    currency: string
    /** YYYY-MM-DD */
    quoteDate: string
    holidays: readonly HolidayRow[]
    weekends: WeekendTable
    maxAgeWorkingDays: number
  }
): LockPick {
  if (q.currency === 'AED') return { kind: 'none_needed', rate: '1' }
  const usable = rates
    .filter((r) => r.currency === q.currency && r.rateDate <= q.quoteDate)
    .sort((a, b) =>
      a.rateDate === b.rateDate
        ? PREFER[a.source] - PREFER[b.source]
        : a.rateDate < b.rateDate
          ? 1
          : -1
    )
  const best = usable[0] ?? null
  if (!best) return { kind: 'stale', latest: null, ageWorkingDays: null }
  const age = workingDaysBetween(
    toCal(best.rateDate),
    toCal(q.quoteDate),
    'AE',
    q.holidays,
    q.weekends
  )
  if (age > q.maxAgeWorkingDays) return { kind: 'stale', latest: best, ageWorkingDays: age }
  return {
    kind: 'locked',
    rateId: best.id,
    rate: best.rateToAed,
    rateDate: best.rateDate,
    source: best.source,
  }
}

/** Is today a day the Central Bank publishes (a UAE working day)? */
export function isFxPublishingDay(
  date: string,
  holidays: readonly HolidayRow[],
  weekends: WeekendTable
): boolean {
  return isWorkingDay(toCal(date), 'AE', holidays, weekends)
}

/** The day after `date`, as YYYY-MM-DD (helper for back-fill loops). */
export function dayAfter(date: string): string {
  return dateKey(nextDate(toCal(date)))
}
