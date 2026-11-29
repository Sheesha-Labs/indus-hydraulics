import { subtractWorkingDays } from '../questions/clock'
import {
  addWorkingDays,
  type CalendarDate,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'
import { dateKey } from '../calendar/zoned'

/**
 * Reply-by for a supplier RFQ (S12-T04, P10 defaults, board 134 "Reply-by"): the earlier of send + 3 UAE working
 * days and the client deadline − 2 working days; one working day more for suppliers in the listed countries (China
 * and Japan by default); never earlier than send + 1 working day — when the deadline forces it, the date is that
 * floor and `tooTight` says the UI must warn. Pure; the calendar is passed in.
 */
export interface ReplyByRule {
  workingDays: number
  beforeClientDeadline: number
  extraDaysCountries: readonly string[]
}

export interface ReplyByInput {
  sendDate: CalendarDate
  clientDeadline: CalendarDate | null
  supplierCountry: string | null
  rule: ReplyByRule
  holidays: readonly HolidayRow[]
  weekends: WeekendTable
}

export interface ReplyBy {
  date: CalendarDate
  tooTight: boolean
  /** What decided it, for Why?: 'working_days' | 'deadline' | 'floor'. */
  basis: 'working_days' | 'deadline' | 'floor'
  extraDay: boolean
}

const UAE = 'AE'
const cmp = (a: CalendarDate, b: CalendarDate) => dateKey(a).localeCompare(dateKey(b))

export function computeReplyBy(i: ReplyByInput): ReplyBy {
  const cal = [UAE, i.holidays, i.weekends] as const
  const byDays = addWorkingDays(i.sendDate, i.rule.workingDays, ...cal)
  let date = byDays
  let basis: ReplyBy['basis'] = 'working_days'
  if (i.clientDeadline) {
    const byDeadline = subtractWorkingDays(
      i.clientDeadline,
      i.rule.beforeClientDeadline,
      UAE,
      i.holidays,
      i.weekends
    )
    if (cmp(byDeadline, date) < 0) {
      date = byDeadline
      basis = 'deadline'
    }
  }
  const extraDay =
    !!i.supplierCountry && i.rule.extraDaysCountries.includes(i.supplierCountry.toUpperCase())
  if (extraDay) date = addWorkingDays(date, 1, ...cal)
  const floor = addWorkingDays(i.sendDate, 1, ...cal)
  if (cmp(date, floor) < 0) return { date: floor, tooTight: true, basis: 'floor', extraDay }
  return { date, tooTight: false, basis, extraDay }
}

const COUNTRY_NAME: Readonly<Record<string, string>> = {
  CN: 'China',
  JP: 'Japan',
  KR: 'Korea',
  TW: 'Taiwan',
  IN: 'India',
  US: 'the United States',
  DE: 'Germany',
  IT: 'Italy',
}

/** The rule as people read it (board 134 "Reply-by" card). */
export function replyByRuleText(rule: ReplyByRule, deadlineLabel: string | null): string {
  const extra = rule.extraDaysCountries.map((c) => COUNTRY_NAME[c] ?? c)
  const list =
    extra.length > 1 ? `${extra.slice(0, -1).join(', ')} and ${extra.at(-1)}` : (extra[0] ?? '')
  const base = `Default ${rule.workingDays} working days from send, or ${rule.beforeClientDeadline} before the client deadline${deadlineLabel ? ` (${deadlineLabel})` : ''}, whichever is earlier`
  return extra.length ? `${base}; ${list} get one more day.` : `${base}.`
}
