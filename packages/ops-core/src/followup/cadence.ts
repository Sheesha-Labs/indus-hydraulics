// Follow-up cadences (S22-T01; board 67, behaviour "The enquiry flow" step 9). Pure: the cadence rows are database
// content (Settings), the calendar is passed in. A sent quotation is kept warm on the client's cadence: reminders to
// a person (#21) and drafted emails to the client (#22). Never about the quotation's validity (no-validity-chase.ts).
import { z } from 'zod'
import {
  addWorkingDays,
  type CalendarDate,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'
import { dateKey } from '../calendar/zoned'

export const CADENCE_NAMES = ['New client', 'Active', 'Key account', 'Tender'] as const

export const touchKindSchema = z.enum(['reminder_to_user', 'email_to_client'])
export type TouchKind = z.infer<typeof touchKindSchema>

/** follow_up_cadence.steps: the touches after the anchor, then what happens after the last one. */
export const cadenceStepsSchema = z.object({
  /** 'sent': working days after the quotation is sent (or the last logged touch); 'award': after the award date. */
  anchor: z.enum(['sent', 'award']).default('sent'),
  touches: z
    .array(z.object({ afterWorkingDays: z.number().int().min(0).max(260), kind: touchKindSchema }))
    .max(12),
  after: z
    .object({
      everyWorkingDays: z.number().int().min(1).max(260),
      /** Reminders after the last step; null = no limit. */
      maxMore: z.number().int().min(0).max(52).nullable(),
      /** After the extra reminders: an "Unresponsive" task. */
      thenTask: z.boolean(),
    })
    .nullable(),
})
export type CadenceSteps = z.infer<typeof cadenceStepsSchema>

export type CadenceRef = { name: string; steps: CadenceSteps }

/**
 * Which cadence a quotation follows: Tender for a tender; else the client's own; else New client while the client
 * has never won an order with us, Active after.
 */
export function resolveCadence(i: {
  isTender: boolean
  clientCadence: CadenceRef | null
  wonOrders: number
  cadences: readonly CadenceRef[]
}): CadenceRef | null {
  const by = (n: string) => i.cadences.find((c) => c.name === n) ?? null
  if (i.isTender) return by('Tender')
  if (i.clientCadence) return i.clientCadence
  return by(i.wonOrders > 0 ? 'Active' : 'New client')
}

export type PlannedTouch = {
  /** YYYY-MM-DD */
  due: string
  kind: TouchKind | 'unresponsive_task'
  /** Stable within one plan: "s0", "s1", "a1" (after rule), "u" (the task). */
  step: string
  /** The anchor's day: a logged touch starts a new plan, so (anchor, step) is the idempotency key. */
  anchor: string
  /** "Active client · 12 working days after sending", for Why? */
  why: string
}

export type Calendar = { country: string; holidays: readonly HolidayRow[]; weekends: WeekendTable }

/**
 * The touches of one sent quotation. The plan restarts from the last logged touch (a person spoke to the client);
 * a pause suppresses everything due before it; a closed or superseded quotation, and a tender without its award
 * date, have no touches.
 */
export function planTouches(i: {
  cadence: CadenceRef
  sentOn: CalendarDate
  lastTouchOn?: CalendarDate | null
  awardOn?: CalendarDate | null
  pausedUntil?: CalendarDate | null
  ended: boolean
  calendar: Calendar
}): PlannedTouch[] {
  if (i.ended) return []
  const s = i.cadence.steps
  const restarted = !!i.lastTouchOn && dateKey(i.lastTouchOn) > dateKey(i.sentOn)
  const anchorDay =
    s.anchor === 'award' ? (i.awardOn ?? null) : restarted ? i.lastTouchOn! : i.sentOn
  if (!anchorDay) return []
  const anchor = dateKey(anchorDay)
  const add = (n: number) =>
    dateKey(
      addWorkingDays(anchorDay, n, i.calendar.country, i.calendar.holidays, i.calendar.weekends)
    )
  const from =
    s.anchor === 'award' ? 'the award date' : restarted ? 'the last follow-up' : 'sending'
  const out: PlannedTouch[] = s.touches.map((t, n) => ({
    due: add(t.afterWorkingDays),
    kind: t.kind,
    step: `s${n}`,
    anchor,
    why: `${i.cadence.name} · ${t.afterWorkingDays} working days after ${from}`,
  }))
  const last = s.touches.at(-1)?.afterWorkingDays ?? 0
  if (s.after) {
    const count = s.after.maxMore ?? 6
    for (let k = 1; k <= count; k += 1)
      out.push({
        due: add(last + k * s.after.everyWorkingDays),
        kind: 'reminder_to_user',
        step: `a${k}`,
        anchor,
        why: `${i.cadence.name} · every ${s.after.everyWorkingDays} working days after the last step (${k} of ${s.after.maxMore ?? 'no limit'})`,
      })
    if (s.after.thenTask && s.after.maxMore !== null)
      out.push({
        due: add(last + (count + 1) * s.after.everyWorkingDays),
        kind: 'unresponsive_task',
        step: 'u',
        anchor,
        why: `${i.cadence.name} · no answer after ${s.touches.length + count} touches`,
      })
  }
  const paused = i.pausedUntil ? dateKey(i.pausedUntil) : null
  return paused ? out.filter((t) => t.due >= paused) : out
}

/** The touches due on or before `today` (YYYY-MM-DD). */
export function dueTouches(plan: readonly PlannedTouch[], today: string): PlannedTouch[] {
  return plan.filter((t) => t.due <= today)
}
