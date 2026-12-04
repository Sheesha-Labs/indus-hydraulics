import {
  addWorkingDays,
  isWorkingDay,
  nextWorkingDay,
  type CalendarDate,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'
import { dateKey, instantAt, localDateKey, nextDate } from '../calendar/zoned'
import { nextSendSlot, type SendTimingRules, type Slot } from '../sending/next-send-slot'
import type { RecipientStatus } from '../state/labels'

/**
 * Chasing suppliers who have not answered an RFQ (S14-T01, ADR-10, board 99 rule, board 138). Pure: the rules are
 * the chase_suppliers Autopilot rules, and the calendar (holidays, weekends) is database content passed in.
 *
 *   base date    reply-by; for a partial quote, the date the supplier promised the rest. None while a question
 *                is open (the reply-by is paused, board 64) or once the recipient is done.
 *   chaser 1     base date + firstAfterWorkingDays working days in the SUPPLIER's country
 *   chaser k>1   the day the last chaser left + everyWorkingDays working days
 *   after max    (3 at most) escalate to the Owner: call, try another contact, or drop and ask another
 *   out of office  chasers wait until the first working day after the return date, never earlier
 *   slot         the supplier-chaser send slot: the supplier's local morning on a working day, never on a local
 *                Friday after noFridayAfter and never at the local weekend
 */
export interface ChaserRules {
  firstAfterWorkingDays: number
  everyWorkingDays: number
  max: number
  skipOutOfOffice: boolean
  noFridayAfter: string
}

export const MAX_CHASERS = 3

export interface ChaseRecipient {
  status: RecipientStatus
  /** YYYY-MM-DD */
  replyBy: string | null
  /** YYYY-MM-DD, for a partial quote. */
  promisedBy: string | null
  chasersSent: number
  /** The instant the last chaser left. */
  lastChasedAt: Date | null
  /** YYYY-MM-DD: the last day of the supplier's absence. */
  outOfOfficeUntil: string | null
  escalated: boolean
  country: string
  tz: string
}

export type ChasePlan =
  | { kind: 'none'; why: 'not_chaseable' | 'no_reply_by' | 'escalated' }
  | { kind: 'wait'; until: string | null; reason: 'ooo' | 'paused' | 'not_due' }
  | { kind: 'chase'; n: number; dueDate: string }
  | { kind: 'escalate' }

const CHASEABLE: ReadonlySet<RecipientStatus> = new Set([
  'sent',
  'opened',
  'auto_reply',
  'no_reply',
  'partial_quote',
])

export function parseDay(key: string): CalendarDate {
  const [y, m, d] = key.slice(0, 10).split('-').map(Number)
  return { year: y ?? 1970, month: m ?? 1, day: d ?? 1 }
}

/** The date chasers count from, or null (paused, finished, not yet sent). */
export function chaseBaseDate(
  r: Pick<ChaseRecipient, 'status' | 'replyBy' | 'promisedBy'>
): string | null {
  if (r.status === 'replied_question') return null
  if (!CHASEABLE.has(r.status)) return null
  if (r.status === 'partial_quote') return r.promisedBy ?? r.replyBy
  return r.replyBy
}

/** The first working day after an absence: chasers and the reply-by never fall before it. */
export function backFromLeave(
  outOfOfficeUntil: string,
  country: string,
  holidays: readonly HolidayRow[],
  weekends: WeekendTable
): string {
  return dateKey(nextWorkingDay(nextDate(parseDay(outOfOfficeUntil)), country, holidays, weekends))
}

/**
 * Reply-by after an out-of-office (board 138 "Reply-by moved from 27 to 28 Nov; chasers wait"): the later of the
 * reply-by and the first working day after the return.
 */
export function movedReplyByForOoo(
  replyBy: string,
  outOfOfficeUntil: string,
  country: string,
  holidays: readonly HolidayRow[],
  weekends: WeekendTable
): string {
  const back = backFromLeave(outOfOfficeUntil, country, holidays, weekends)
  return back > replyBy.slice(0, 10) ? back : replyBy.slice(0, 10)
}

/** True once the supplier's local date is after the reply-by (the recipient becomes "No reply"). */
export function replyByPassed(replyBy: string | null, now: Date, tz: string): boolean {
  return !!replyBy && localDateKey(now, tz) > replyBy.slice(0, 10)
}

export function planNextChase(input: {
  recipient: ChaseRecipient
  rules: ChaserRules
  now: Date
  holidays: readonly HolidayRow[]
  weekends: WeekendTable
  /**
   * S32-T07 (P16): a tender's chasers are worked from its plan: chaser n is due `offsets[n-1]` working days from
   * the reply-by (settings `tenders.chaser_offsets_working_days`, default [-1, 0]), at most three.
   */
  tenderOffsets?: readonly number[] | null
}): ChasePlan {
  const { recipient: r, rules, holidays, weekends } = input
  if (r.escalated) return { kind: 'none', why: 'escalated' }
  if (r.status === 'replied_question') return { kind: 'wait', until: null, reason: 'paused' }
  if (!CHASEABLE.has(r.status)) return { kind: 'none', why: 'not_chaseable' }
  const base = chaseBaseDate(r)
  if (!base) return { kind: 'none', why: 'no_reply_by' }
  const offsets = input.tenderOffsets?.length ? input.tenderOffsets.slice(0, MAX_CHASERS) : null
  const max = offsets ? offsets.length : Math.min(MAX_CHASERS, Math.max(1, rules.max))
  if (r.chasersSent >= max) return { kind: 'escalate' }

  const cal = [r.country, holidays, weekends] as const
  let due = offsets
    ? tenderDue(base, offsets[r.chasersSent]!, r.country, holidays, weekends)
    : r.chasersSent === 0 || !r.lastChasedAt
      ? dateKey(addWorkingDays(nextDate(parseDay(base)), rules.firstAfterWorkingDays - 1, ...cal))
      : dateKey(
          addWorkingDays(
            nextDate(parseDay(localDateKey(r.lastChasedAt, r.tz))),
            rules.everyWorkingDays - 1,
            ...cal
          )
        )
  const today = localDateKey(input.now, r.tz)
  if (rules.skipOutOfOffice && r.outOfOfficeUntil) {
    const back = backFromLeave(r.outOfOfficeUntil, ...cal)
    if (back > due) due = back
    if (today < back) return { kind: 'wait', until: back, reason: 'ooo' }
  }
  if (today < due) return { kind: 'wait', until: due, reason: 'not_due' }
  return { kind: 'chase', n: r.chasersSent + 1, dueDate: due }
}

/** A working-day offset from the reply-by (negative: before it; 0: the reply-by itself, or the next working day). */
function tenderDue(
  base: string,
  offset: number,
  country: string,
  holidays: readonly HolidayRow[],
  weekends: WeekendTable
): string {
  let d = parseDay(base)
  if (offset >= 0) return dateKey(addWorkingDays(d, offset, country, holidays, weekends))
  for (let left = -offset, i = 0; left > 0 && i < 400; i += 1) {
    const x = new Date(Date.UTC(d.year, d.month - 1, d.day - 1))
    d = { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() }
    if (isWorkingDay(d, country, holidays, weekends)) left -= 1
  }
  return dateKey(d)
}

/**
 * When a chaser due on `dueDate` may leave: the supplier-chaser slot from the start of that local day (or now, if
 * later), with the rule's Friday cut-off.
 */
export function chaserSlot(input: {
  dueDate: string
  now: Date
  recipient: { country: string; tz: string; outOfOfficeUntil: string | null }
  rules: Pick<ChaserRules, 'noFridayAfter' | 'skipOutOfOffice'>
  timing: SendTimingRules
  holidays: readonly HolidayRow[]
  weekends: WeekendTable
}): Slot {
  const startOfDue = instantAt(parseDay(input.dueDate), 0, 0, input.recipient.tz)
  return nextSendSlot({
    now: startOfDue.getTime() > input.now.getTime() ? startOfDue : input.now,
    kind: 'supplier_chaser',
    audience: 'supplier',
    recipient: {
      country: input.recipient.country,
      tz: input.recipient.tz,
      outOfOfficeUntil: input.rules.skipOutOfOffice ? input.recipient.outOfOfficeUntil : null,
    },
    rules: { ...input.timing, chaserNoFridayAfter: input.rules.noFridayAfter },
    holidays: input.holidays,
    weekends: input.weekends,
  })
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "Mon 09:00 Osaka = 04:00 Dubai" (board 138 Chasing view), or "Mon 09:00 Dubai" for a UAE supplier. */
export function localTimeLabel(at: Date, tz: string, homeTz = 'Asia/Dubai'): string {
  const fmt = (z: string) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: z,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(at)
    const day = DAY[new Date(`${localDateKey(at, z)}T00:00:00Z`).getUTCDay()]!
    return { day, time: parts, key: localDateKey(at, z) }
  }
  const city = (z: string) => z.split('/').pop()!.replace(/_/g, ' ')
  const local = fmt(tz)
  if (tz === homeTz) return `${local.day} ${local.time} ${city(homeTz)}`
  const home = fmt(homeTz)
  return `${local.day} ${local.time} ${city(tz)} = ${home.key === local.key ? '' : `${home.day} `}${home.time} ${city(homeTz)}`
}
