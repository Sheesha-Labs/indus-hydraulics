import { offsetMinutes, wallTime } from '../calendar/zoned'

/**
 * The tender header's six milestone cells (board 172): Issued · TQ deadline · Site visit · Clarifications
 * close · Bid closing · Bid validity, and how far the progress rule runs. The rule is accent over every cell
 * up to the last milestone already passed, bad over Bid closing (the hard deadline), and the line colour
 * elsewhere. Times show in the console's zone (Asia/Dubai, "GST (UTC+4)"); a buyer in another zone also gets
 * the closing time in theirs.
 */
export interface MilestoneInput {
  issuedAt: Date | null
  tqDeadline: Date | null
  siteVisitAt: Date | null
  clarificationsCloseAt: Date | null
  closingAt: Date
  buyerTimezone: string
  bidValidityDays: number | null
}

export interface MilestoneCell {
  key: 'issued' | 'tq_deadline' | 'site_visit' | 'clarifications' | 'bid_closing' | 'bid_validity'
  label: string
  value: string
  /** A second line: the buyer's own closing time when their zone differs. */
  sub?: string
  rule: 'accent' | 'bad' | 'line'
}

export const CONSOLE_TZ = 'Asia/Dubai'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const pad = (n: number) => String(n).padStart(2, '0')

/** "6 Nov" */
export function fmtDayMonth(d: Date, tz = CONSOLE_TZ): string {
  const w = wallTime(d, tz)
  return `${w.day} ${MONTHS[w.month - 1]}`
}

/** "Thu 20 Nov" */
export function fmtWeekdayDay(d: Date, tz = CONSOLE_TZ): string {
  const w = wallTime(d, tz)
  return `${DAYS[w.weekday]} ${w.day} ${MONTHS[w.month - 1]}`
}

/** "14:00" */
export function fmtClock(d: Date, tz = CONSOLE_TZ): string {
  const w = wallTime(d, tz)
  return `${pad(w.hour)}:${pad(w.minute)}`
}

/** "UTC+4", "UTC+5:30", "UTC−3" */
export function utcOffsetLabel(at: Date, tz: string): string {
  const m = offsetMinutes(at, tz)
  const sign = m < 0 ? '−' : '+'
  const a = Math.abs(m)
  return `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${pad(a % 60)}` : ''}`
}

const ZONE_ABBR: Readonly<Record<string, string>> = {
  'Asia/Dubai': 'GST',
  'Asia/Muscat': 'GST',
  'Asia/Riyadh': 'AST',
  'Asia/Qatar': 'AST',
  'Asia/Kuwait': 'AST',
  'Asia/Bahrain': 'AST',
  'Asia/Baghdad': 'AST',
  'Asia/Kolkata': 'IST',
  'Europe/London': 'UK time',
}

/** "GST (UTC+4)" or, without a known abbreviation, the zone's city "Lagos (UTC+1)". */
export function zoneLabel(at: Date, tz: string): string {
  const name = ZONE_ABBR[tz] ?? tz.split('/').pop()!.replace(/_/g, ' ')
  return `${name} (${utcOffsetLabel(at, tz)})`
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000)
}

export function milestones(t: MilestoneInput, now: Date): MilestoneCell[] {
  const dt = (d: Date | null, withTime: boolean) =>
    d ? (withTime ? `${fmtDayMonth(d)} ${fmtClock(d)}` : fmtDayMonth(d)) : 'None'
  const closing = `${fmtWeekdayDay(t.closingAt)} · ${fmtClock(t.closingAt)} ${zoneLabel(t.closingAt, CONSOLE_TZ)}`
  const buyerDiffers =
    t.buyerTimezone !== CONSOLE_TZ &&
    offsetMinutes(t.closingAt, t.buyerTimezone) !== offsetMinutes(t.closingAt, CONSOLE_TZ)
  const cells: Omit<MilestoneCell, 'rule'>[] = [
    { key: 'issued', label: 'Issued', value: dt(t.issuedAt, false) },
    { key: 'tq_deadline', label: 'TQ deadline', value: dt(t.tqDeadline, true) },
    { key: 'site_visit', label: 'Site visit', value: dt(t.siteVisitAt, true) },
    {
      key: 'clarifications',
      label: 'Clarifications close',
      value: dt(t.clarificationsCloseAt, true),
    },
    {
      key: 'bid_closing',
      label: 'Bid closing',
      value: closing,
      ...(buyerDiffers
        ? {
            sub: `${fmtClock(t.closingAt, t.buyerTimezone)} ${zoneLabel(t.closingAt, t.buyerTimezone)} for the buyer`,
          }
        : {}),
    },
    {
      key: 'bid_validity',
      label: 'Bid validity',
      value: t.bidValidityDays
        ? `${t.bidValidityDays} days · to ${fmtDayMonth(addDays(t.closingAt, t.bidValidityDays))}`
        : 'Not stated',
    },
  ]
  const dates = [t.issuedAt, t.tqDeadline, t.siteVisitAt, t.clarificationsCloseAt]
  let lastPassed = -1
  dates.forEach((d, i) => {
    if (d && d.getTime() <= now.getTime()) lastPassed = i
  })
  return cells.map((c, i) => ({
    ...c,
    rule: c.key === 'bid_closing' ? 'bad' : i <= lastPassed ? 'accent' : 'line',
  }))
}
