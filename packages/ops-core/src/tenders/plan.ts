import {
  addWorkingDays,
  isWorkingDay,
  workingDaysBetween,
  type CalendarDate,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'
import { dateKey, instantAt, wallTime } from '../calendar/zoned'

/**
 * The tender working-back plan (S32-T01, board 172). The closing time is the only clock that matters: the
 * submission is planned `submissionLeadWorkingDays` working days before it at the same local time (P16
 * default 1), and every earlier step is worked back from the submission on the shared working-day calendar
 * (the AE calendar: weekends and ops.holiday rows). Dates are calendar dates in the buyer's zone. Pure: the
 * clock is an argument.
 */
export const PLAN_STEP_KEYS = [
  'supplier_rfqs_out',
  'tqs_raised',
  'supplier_reply_by',
  'compare_and_price',
  'internal_review',
  'submission',
  'bid_closing',
] as const
export type PlanStepKey = (typeof PLAN_STEP_KEYS)[number]

export const PLAN_STEP_LABEL = {
  supplier_rfqs_out: 'Supplier RFQs out',
  tqs_raised: 'TQs raised',
  supplier_reply_by: 'Supplier reply-by',
  compare_and_price: 'Compare and price',
  internal_review: 'Internal review',
  submission: 'Submission',
  bid_closing: 'Bid closing',
} as const satisfies Record<PlanStepKey, string>

export type PlanStepStatusValue = 'planned' | 'done' | 'late' | 'at_risk' | 'hard_deadline'

/** Working days each step sits before the next one (settings `tenders.plan_offsets`). */
export interface PlanOffsets {
  internal_review: number
  compare_and_price: number
  supplier_reply_by: number
  supplier_rfqs_out: number
}

export const DEFAULT_PLAN_OFFSETS: PlanOffsets = {
  internal_review: 1,
  compare_and_price: 1,
  supplier_reply_by: 1,
  supplier_rfqs_out: 3,
}

export interface TenderCalendar {
  /** The country whose working days count (Indus works on the AE calendar). */
  country: string
  holidays: readonly HolidayRow[]
  weekends: WeekendTable
}

/** One supplier RFQ recipient on the tender's enquiry. */
export interface PlanRecipient {
  id: string
  supplierId: string
  supplierName: string
  contactName: string | null
  phone: string | null
  /** The trade group's label ("Penetrators"), never a client word. */
  groupLabel: string | null
  replyBy: Date | null
  /** When a quote (or a regret) arrived; null while waiting. */
  answeredAt: Date | null
  /** Removed, withdrawn or declined: no longer waited on. */
  closed: boolean
}

export interface PlanInput {
  closingAt: Date
  buyerTimezone: string
  tqDeadline: Date | null
  submissionLeadWorkingDays: number
  offsets: PlanOffsets
  calendar: TenderCalendar
  /** Recorded completions; a step with one is done. */
  actuals: Partial<Record<PlanStepKey, Date | null>>
  recipients: readonly PlanRecipient[]
  now: Date
}

export interface PlanStep {
  key: PlanStepKey
  label: string
  position: number
  plannedAt: Date
  /** A date-only step is shown and judged by its date; a timed one by the instant. */
  dateOnly: boolean
  actualAt: Date | null
  status: PlanStepStatusValue
  /** Supplier reply-by: recipients past their reply-by with nothing back. */
  lateCount: number
  lateWorkingDays: number
  /** Working days from today to the step (negative when late); null when done. */
  slackWorkingDays: number | null
}

const DATE_ONLY_HOUR = 12

function calDate(instant: Date, tz: string): CalendarDate {
  const w = wallTime(instant, tz)
  return { year: w.year, month: w.month, day: w.day }
}

function prevDate(d: CalendarDate): CalendarDate {
  const x = new Date(Date.UTC(d.year, d.month - 1, d.day - 1))
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() }
}

/** `n` working days before `date` (n = 0: the date itself if working, else the working day before it). */
export function workingDaysBefore(
  date: CalendarDate,
  n: number,
  cal: TenderCalendar
): CalendarDate {
  const working = (d: CalendarDate) => isWorkingDay(d, cal.country, cal.holidays, cal.weekends)
  let d = date
  for (let i = 0; i < 370 && !working(d); i += 1) d = prevDate(d)
  for (let k = 0; k < n; k += 1) {
    d = prevDate(d)
    for (let i = 0; i < 370 && !working(d); i += 1) d = prevDate(d)
  }
  return d
}

/** Working days after `from` up to `to`; negative when `to` is earlier. */
function signedWorkingDays(from: CalendarDate, to: CalendarDate, cal: TenderCalendar): number {
  const a = dateKey(from)
  const b = dateKey(to)
  if (a === b) return 0
  return a < b
    ? workingDaysBetween(from, to, cal.country, cal.holidays, cal.weekends)
    : -workingDaysBetween(to, from, cal.country, cal.holidays, cal.weekends)
}

interface Planned {
  key: PlanStepKey
  date: CalendarDate
  at: Date
  dateOnly: boolean
}

/** The planned dates only (no statuses): what changes when a date or the calendar changes. */
export function plannedDates(i: Omit<PlanInput, 'actuals' | 'recipients' | 'now'>): Planned[] {
  const tz = i.buyerTimezone
  const closeLocal = wallTime(i.closingAt, tz)
  const closeDate = calDate(i.closingAt, tz)
  const submissionDate = workingDaysBefore(closeDate, i.submissionLeadWorkingDays, i.calendar)
  const reviewDate = workingDaysBefore(
    submissionDate,
    Math.max(1, i.offsets.internal_review),
    i.calendar
  )
  const compareDate = workingDaysBefore(reviewDate, i.offsets.compare_and_price, i.calendar)
  const replyDate = workingDaysBefore(compareDate, i.offsets.supplier_reply_by, i.calendar)
  const outDate = workingDaysBefore(replyDate, i.offsets.supplier_rfqs_out, i.calendar)
  const day = (key: PlanStepKey, date: CalendarDate): Planned => ({
    key,
    date,
    at: instantAt(date, DATE_ONLY_HOUR, 0, tz),
    dateOnly: true,
  })
  const out: Planned[] = [day('supplier_rfqs_out', outDate)]
  if (i.tqDeadline)
    out.push({
      key: 'tqs_raised',
      date: calDate(i.tqDeadline, tz),
      at: i.tqDeadline,
      dateOnly: false,
    })
  out.push(
    day('supplier_reply_by', replyDate),
    day('compare_and_price', compareDate),
    day('internal_review', reviewDate),
    {
      key: 'submission',
      date: submissionDate,
      at: instantAt(submissionDate, closeLocal.hour, closeLocal.minute, tz),
      dateOnly: false,
    },
    { key: 'bid_closing', date: closeDate, at: i.closingAt, dateOnly: false }
  )
  return out
}

/** Recipients still waited on and past their reply-by (or the plan's reply-by when they have none). */
export function lateRecipients(
  recipients: readonly PlanRecipient[],
  planReplyBy: Date,
  now: Date
): PlanRecipient[] {
  return recipients.filter(
    (r) => !r.closed && !r.answeredAt && now.getTime() > (r.replyBy ?? planReplyBy).getTime()
  )
}

export function planBackwards(i: PlanInput): PlanStep[] {
  const tz = i.buyerTimezone
  const today = calDate(i.now, tz)
  const todayKey = dateKey(today)
  const planned = plannedDates(i)
  const replyPlan = planned.find((p) => p.key === 'supplier_reply_by')!
  const late = lateRecipients(i.recipients, replyPlan.at, i.now)
  const live = i.recipients.filter((r) => !r.closed)
  const replyActual =
    i.actuals.supplier_reply_by ??
    (live.length > 0 && live.every((r) => r.answeredAt)
      ? new Date(Math.max(...live.map((r) => r.answeredAt!.getTime())))
      : null)

  const steps: PlanStep[] = []
  let predecessorLate = false
  planned.forEach((p, position) => {
    const actual =
      p.key === 'supplier_reply_by'
        ? replyActual
        : p.key === 'bid_closing'
          ? (i.actuals.bid_closing ??
            (i.now.getTime() > i.closingAt.getTime() ? i.closingAt : null))
          : (i.actuals[p.key] ?? null)
    const passed = p.dateOnly ? todayKey > dateKey(p.date) : i.now.getTime() > p.at.getTime()
    const lateWorkingDays = passed ? Math.max(0, signedWorkingDays(p.date, today, i.calendar)) : 0
    let status: PlanStepStatusValue
    let lateCount = 0
    let slack: number | null = null
    if (actual) status = 'done'
    else if (p.key === 'bid_closing') {
      status = 'hard_deadline'
      slack = signedWorkingDays(today, p.date, i.calendar)
    } else {
      if (p.key === 'supplier_reply_by') lateCount = late.length
      const isLate = passed || lateCount > 0
      slack = isLate
        ? lateWorkingDays
          ? -lateWorkingDays
          : 0
        : signedWorkingDays(today, p.date, i.calendar)
      status = isLate ? 'late' : predecessorLate && slack <= 1 ? 'at_risk' : 'planned'
    }
    if (status === 'late') predecessorLate = true
    steps.push({
      key: p.key,
      label: PLAN_STEP_LABEL[p.key],
      position,
      plannedAt: p.at,
      dateOnly: p.dateOnly,
      actualAt: actual,
      status,
      lateCount,
      lateWorkingDays: status === 'late' ? lateWorkingDays : 0,
      slackWorkingDays: slack,
    })
  })
  return steps
}

export interface DelaySummary {
  lateRecipients: Array<{
    recipientId: string
    supplierId: string
    supplierName: string
    contactName: string | null
    phone: string | null
    groupLabel: string | null
    replyBy: Date
  }>
  /** The latest reply-by among the late recipients. */
  replyBy: Date | null
  plannedCompare: Date | null
  /**
   * When compare can finish if the late replies arrive today: max(today, latest pending reply-by) + offset, and
   * never before the planned compare date.
   */
  projectedCompare: Date | null
  /** Working days from the projected compare to the submission (the slack sentence). */
  slackToSubmission: number | null
  /** The projected compare is later than the planned one. */
  slips: boolean
}

/**
 * The Delay card (board 172): who is past reply-by, where compare slips to and what slack is left before
 * submission. Returned as data; the page writes the sentence. Never mentions the client.
 */
export function delaySummary(
  steps: readonly PlanStep[],
  i: Pick<PlanInput, 'recipients' | 'now' | 'calendar' | 'buyerTimezone' | 'offsets'>
): DelaySummary {
  const tz = i.buyerTimezone
  const reply = steps.find((s) => s.key === 'supplier_reply_by')
  const compare = steps.find((s) => s.key === 'compare_and_price')
  const submission = steps.find((s) => s.key === 'submission')
  const empty: DelaySummary = {
    lateRecipients: [],
    replyBy: null,
    plannedCompare: compare?.plannedAt ?? null,
    projectedCompare: null,
    slackToSubmission: null,
    slips: false,
  }
  if (!reply || reply.status === 'done') return empty
  const late = lateRecipients(i.recipients, reply.plannedAt, i.now)
  if (late.length === 0) return empty
  const pending = i.recipients.filter((r) => !r.closed && !r.answeredAt)
  const latestReply = Math.max(
    i.now.getTime(),
    ...pending.map((r) => (r.replyBy ?? reply.plannedAt).getTime())
  )
  const from = calDate(new Date(latestReply), tz)
  const early = addWorkingDays(
    from,
    i.offsets.compare_and_price,
    i.calendar.country,
    i.calendar.holidays,
    i.calendar.weekends
  )
  // Compare never moves earlier than its plan: a late reply can only push it out.
  const planned = compare ? calDate(compare.plannedAt, tz) : null
  const projected = planned && dateKey(planned) > dateKey(early) ? planned : early
  const lateList = late.map((r) => ({
    recipientId: r.id,
    supplierId: r.supplierId,
    supplierName: r.supplierName,
    contactName: r.contactName,
    phone: r.phone,
    groupLabel: r.groupLabel,
    replyBy: r.replyBy ?? reply.plannedAt,
  }))
  return {
    lateRecipients: lateList,
    replyBy: new Date(Math.max(...lateList.map((r) => r.replyBy.getTime()))),
    plannedCompare: compare?.plannedAt ?? null,
    projectedCompare: instantAt(projected, DATE_ONLY_HOUR, 0, tz),
    slips: !!planned && dateKey(projected) > dateKey(planned),
    slackToSubmission: submission
      ? signedWorkingDays(projected, calDate(submission.plannedAt, tz), i.calendar)
      : null,
  }
}

/** A stable key of the planned dates, for "did the plan change?" (stored as planBasisHash's input). */
export function planDatesKey(steps: readonly Pick<PlanStep, 'key' | 'plannedAt'>[]): string {
  return steps.map((s) => `${s.key}=${s.plannedAt.toISOString()}`).join('|')
}
