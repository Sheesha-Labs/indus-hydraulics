import 'server-only'
import {
  isWorkingDay,
  routeNotification,
  type DeliveryChannelName,
  type WeekendTable,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { opsUrl, sendSystemEmail } from '../mail/system-email'
import { holidaysFor } from '../mail-send/slot'
import { getSetting } from '../settings/get'
import { liveSubscriptions, safePushPayload, sendPush } from './push'

/**
 * The dispatcher's steps (S30-T03, `ops.notify.dispatch`): each a short database step, so no connection is held
 * across a sleep or the push service's HTTP call. `plan` routes one notification (ops-core `routeNotification`);
 * `deliverPush` and `deliverEmail` deliver once per channel; `stillWanted` re-reads it after a quiet-hours hold.
 */
export const REPUSH_AFTER_MS = 10 * 60_000

export interface DispatchPlan {
  notificationId: string
  push: 'now' | 'none' | string
  email: 'now' | 'none' | string
}

const at = (d: 'now' | 'none' | { holdUntil: Date }) =>
  typeof d === 'string' ? d : d.holdUntil.toISOString()

export async function planDispatch(
  notificationId: string,
  now = new Date()
): Promise<DispatchPlan | null> {
  const n = await opsDb.notification.findUnique({
    where: { id: notificationId },
    select: {
      id: true,
      userId: true,
      event: true,
      urgent: true,
      severity: true,
      channels: true,
      resolvedAt: true,
      readAt: true,
      user: { select: { status: true } },
    },
  })
  if (!n || n.resolvedAt || n.readAt || n.user.status !== 'active') return null
  const [pref, holidays, weekends] = await Promise.all([
    opsDb.userPreference.findUnique({ where: { userId: n.userId } }),
    holidaysFor(['AE'], now, 3),
    getSetting('calendar.country_weekends'),
  ])
  const route = routeNotification({
    event: n.event,
    urgent: n.urgent || n.severity === 'urgent' || n.severity === 'critical',
    channels: n.channels as DeliveryChannelName[],
    user: {
      quietHoursStart: pref?.quietHoursStart ?? '22:00',
      quietHoursEnd: pref?.quietHoursEnd ?? '07:00',
      weekendMode: pref?.weekendMode ?? 'urgent_only',
      travelModeUntil: pref?.travelModeUntil ?? null,
      timezone: pref?.timezone ?? 'Asia/Dubai',
    },
    now,
    isWorkingDay: (key) => {
      const [year, month, day] = key.split('-').map(Number) as [number, number, number]
      return isWorkingDay({ year, month, day }, 'AE', holidays, weekends as WeekendTable)
    },
  })
  return { notificationId: n.id, push: at(route.push), email: at(route.email) }
}

/** The earliest hold among the channels, or null. */
export function holdOf(plan: DispatchPlan): string | null {
  const holds = [plan.push, plan.email].filter((d) => d !== 'now' && d !== 'none')
  return holds.length ? holds.sort()[0]! : null
}

export async function markHeld(notificationId: string, until: string): Promise<void> {
  await opsDb.notification.update({
    where: { id: notificationId },
    data: { heldUntil: new Date(until) },
  })
}

/** After a hold: still open, unread and its person active. */
export async function stillWanted(notificationId: string): Promise<boolean> {
  const n = await opsDb.notification.findUnique({
    where: { id: notificationId },
    select: { resolvedAt: true, readAt: true, user: { select: { status: true } } },
  })
  return !!n && !n.resolvedAt && !n.readAt && n.user.status === 'active'
}

/** Push to every live subscription of the person; a bump within 10 minutes of the last push sends nothing. */
export async function deliverPush(
  notificationId: string,
  now = new Date()
): Promise<{ sent: number; skipped?: string }> {
  const n = await opsDb.notification.findUnique({
    where: { id: notificationId },
    select: {
      userId: true,
      title: true,
      body: true,
      actionUrl: true,
      dedupeKey: true,
      urgent: true,
      severity: true,
      pushedAt: true,
    },
  })
  if (!n) return { sent: 0, skipped: 'gone' }
  if (n.pushedAt && now.getTime() - n.pushedAt.getTime() < REPUSH_AFTER_MS)
    return { sent: 0, skipped: 'recent' }
  const subs = await liveSubscriptions([n.userId])
  let sent = 0
  for (const s of subs) {
    const outcome = await sendPush(
      s.id,
      {
        title: n.title,
        body: n.body ?? '',
        url: n.actionUrl ?? '/notifications',
        tag: n.dedupeKey,
      },
      { urgent: n.urgent || n.severity === 'urgent' || n.severity === 'critical' }
    )
    if (outcome === 'sent') sent += 1
  }
  if (sent > 0)
    await opsDb.notification.update({ where: { id: notificationId }, data: { pushedAt: now } })
  return { sent }
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * One email through the system sender (outbound_email, channel system, key `notif-email:<id>`): the title, the
 * line under it and one link into the console. Never Gmail; the queue's idempotency key makes a retry a no-op.
 */
export async function deliverEmail(notificationId: string): Promise<{ status: string }> {
  const n = await opsDb.notification.findUnique({
    where: { id: notificationId },
    select: {
      id: true,
      title: true,
      body: true,
      actionUrl: true,
      emailedAt: true,
      subjectType: true,
      subjectId: true,
      enquiryId: true,
      user: { select: { email: true } },
    },
  })
  if (!n) return { status: 'gone' }
  if (n.emailedAt) return { status: 'already' }
  // The same rule as a lock screen: no amount and no account number leaves in a notification email.
  const safe = safePushPayload({
    title: n.title,
    body: n.body ?? '',
    url: n.actionUrl ?? '/notifications',
    tag: n.id,
  })
  const link = opsUrl(safe.url)
  const title = safe.title
  const sub = safe.body
  const out = await sendSystemEmail({
    kind: 'notification_email',
    to: n.user.email,
    subject: title,
    text: [title, sub, `Open in Indus Operations: ${link}`].filter(Boolean).join('\n\n'),
    html: `<p><strong>${escapeHtml(title)}</strong></p>${sub ? `<p>${escapeHtml(sub)}</p>` : ''}<p><a href="${escapeHtml(link)}">Open in Indus Operations</a></p>`,
    idempotencyKey: `notif-email:${n.id}`,
    links: {
      enquiryId: n.enquiryId,
      subjectType: n.subjectType,
      subjectId: n.subjectId,
    },
  })
  if (out.status === 'sent' || out.status === 'suppressed_preview' || out.status === 'duplicate')
    await opsDb.notification.update({ where: { id: n.id }, data: { emailedAt: new Date() } })
  return { status: out.status }
}
