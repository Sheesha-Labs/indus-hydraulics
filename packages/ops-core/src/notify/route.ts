import { instantAt, localDateKey, minutesOf, nextDate, wallTime } from '../calendar/zoned'
import {
  defaultChannels,
  isLockedNotification,
  isUrgentEvent,
  normaliseChannels,
  type DeliveryChannelName,
} from './channels'

/**
 * Where one notification goes, now or later (S30-T03, board 181, architecture §4.3 "dispatch"). Pure: the
 * dispatcher (`ops.notify.dispatch`) loads the person's preference and schedule, asks this, and delivers.
 *
 * - A locked safety alert goes everywhere at once, whatever the preference, the hour, the weekend or travel.
 * - Otherwise the person's channels decide; Off and Brief only send nothing.
 * - Travel mode: only urgent events push or email; the rest wait for the brief.
 * - A day off (weekend or holiday by the calendar): Urgent only drops non-urgent push and email to the brief; Off
 *   drops every non-locked one; Same as weekdays changes nothing.
 * - Quiet hours (start after end wraps midnight, in the person's zone) hold push and email to the quiet end;
 *   only locked events break quiet hours.
 */
export type NotificationDelivery = 'now' | 'none' | { holdUntil: Date }

export interface NotificationRouteInput {
  event: string
  urgent?: boolean
  /** The person's chosen channels for the event; null when they never saved one (the drawn default). */
  channels: readonly DeliveryChannelName[] | null
  user: {
    quietHoursStart: string
    quietHoursEnd: string
    weekendMode: string
    travelModeUntil: Date | null
    timezone: string
  }
  now: Date
  /** `YYYY-MM-DD` in the person's zone → a working day (weekends and holidays are not). */
  isWorkingDay: (dateKey: string) => boolean
}

export interface NotificationRoute {
  inApp: boolean
  push: NotificationDelivery
  email: NotificationDelivery
  brief: boolean
}

/** Events without a row of their own on board 181 follow the row that covers them. */
const COVERED_BY: Readonly<Record<string, string>> = {
  callback_overdue: 'callback_requested',
}

/** An operational alert that is not on board 181 still reaches the Owner beyond the bell. */
const OPERATIONAL: Readonly<Record<string, readonly DeliveryChannelName[]>> = {
  intake_not_reaching: ['in_app', 'push', 'email'],
  // S36: work has stopped or a send needs a person; the banner shows it too.
  ai_provider_unavailable: ['in_app', 'push'],
  zoho_sync_failing: ['in_app', 'email'],
  send_needs_decision: ['in_app', 'push'],
}

/** The channels an event uses for a person: their saved set, or the drawn default. */
export function channelsFor(
  event: string,
  saved: readonly DeliveryChannelName[] | null
): DeliveryChannelName[] {
  const key = COVERED_BY[event] ?? event
  return normaliseChannels(key, saved ?? OPERATIONAL[key] ?? defaultChannels(key))
}

/** Minutes past midnight in the zone. */
function minuteOfDay(at: Date, tz: string): number {
  const w = wallTime(at, tz)
  return w.hour * 60 + w.minute
}

/** True while `at` is inside [start, end) in the zone; start after end wraps midnight. */
export function inQuietHours(at: Date, start: string, end: string, tz: string): boolean {
  const s = minutesOf(start)
  const e = minutesOf(end)
  if (s === e) return false
  const m = minuteOfDay(at, tz)
  return s < e ? m >= s && m < e : m >= s || m < e
}

/** The next instant the zone's clock reads `end` after `at`. */
export function quietEnd(at: Date, end: string, tz: string): Date {
  const w = wallTime(at, tz)
  const today = { year: w.year, month: w.month, day: w.day }
  const e = minutesOf(end)
  const candidate = instantAt(today, Math.floor(e / 60), e % 60, tz)
  return candidate.getTime() > at.getTime()
    ? candidate
    : instantAt(nextDate(today), Math.floor(e / 60), e % 60, tz)
}

export function routeNotification(input: NotificationRouteInput): NotificationRoute {
  if (isLockedNotification(input.event))
    return { inApp: true, push: 'now', email: 'now', brief: true }

  const channels = channelsFor(input.event, input.channels)
  const inApp = channels.includes('in_app')
  const brief = channels.includes('brief_only') || inApp
  let push: NotificationDelivery = channels.includes('push') ? 'now' : 'none'
  let email: NotificationDelivery = channels.includes('email') ? 'now' : 'none'
  if (push === 'none' && email === 'none') return { inApp, push, email, brief }

  const urgent = input.urgent === true || isUrgentEvent(input.event)
  const { user, now } = input
  const drop = () => {
    push = 'none'
    email = 'none'
  }

  if (user.travelModeUntil && now.getTime() <= user.travelModeUntil.getTime() && !urgent) drop()

  if (!input.isWorkingDay(localDateKey(now, user.timezone))) {
    if (user.weekendMode === 'off' || (user.weekendMode === 'urgent_only' && !urgent)) drop()
  }

  if (
    (push !== 'none' || email !== 'none') &&
    inQuietHours(now, user.quietHoursStart, user.quietHoursEnd, user.timezone)
  ) {
    const until = quietEnd(now, user.quietHoursEnd, user.timezone)
    if (push !== 'none') push = { holdUntil: until }
    if (email !== 'none') email = { holdUntil: until }
  }
  return { inApp, push, email, brief: true }
}
