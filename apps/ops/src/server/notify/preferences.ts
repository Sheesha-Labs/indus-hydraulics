import 'server-only'
import {
  defaultChannels,
  EVENT_LABELS,
  isLockedNotification,
  normaliseChannels,
  PREFERENCE_EVENTS,
  refuseChange,
  summaryChannel,
  type DeliveryChannelName,
  type PreferenceEvent,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { pushConfigured } from './push'

/**
 * Board 181 · Settings › Notifications (S30-T02): one person's channels per event, quiet hours, weekends, travel
 * mode, the morning brief and evening summary, and their phones. Everything here is the person's own; the
 * locked safety alerts cannot be changed (refused here and by the CHECK on notification_preference).
 */
export interface PreferenceRow {
  event: PreferenceEvent
  label: string
  channels: DeliveryChannelName[]
  locked: boolean
}

export interface DeviceRow {
  id: string
  label: string
  addedAt: string
  lastUsedAt: string | null
  /** This browser's own subscription (the page marks it). */
  endpointHash: string
}

export interface PreferencesPage {
  rows: PreferenceRow[]
  quietHoursStart: string
  quietHoursEnd: string
  weekendMode: 'same_as_weekdays' | 'urgent_only' | 'off'
  /** yyyy-mm-dd, or null when travel mode is off. */
  travelModeUntil: string | null
  briefEnabled: boolean
  briefTime: string
  eveningSummary: boolean
  devices: DeviceRow[]
  pushAvailable: boolean
}

const WEEKEND_MODES = ['same_as_weekdays', 'urgent_only', 'off'] as const

function weekendMode(v: string): PreferencesPage['weekendMode'] {
  return (WEEKEND_MODES as readonly string[]).includes(v)
    ? (v as PreferencesPage['weekendMode'])
    : 'urgent_only'
}

/** A short, stable id for an endpoint, so the page can say "this browser" without seeing the URL. */
export function endpointHash(endpoint: string): string {
  let h = 2166136261
  for (let i = 0; i < endpoint.length; i++) h = Math.imul(h ^ endpoint.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

export async function preferencesPage(userId: string): Promise<PreferencesPage> {
  const [saved, pref, subs] = await opsDb.$transaction([
    opsDb.notificationPreference.findMany({
      where: { userId },
      select: { event: true, channels: true },
    }),
    opsDb.userPreference.findUnique({ where: { userId } }),
    opsDb.pushSubscription.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, label: true, createdAt: true, lastUsedAt: true, endpoint: true },
    }),
  ])
  const byEvent = new Map(saved.map((s) => [s.event as string, s.channels]))
  return {
    rows: PREFERENCE_EVENTS.map((event) => ({
      event,
      label: EVENT_LABELS[event],
      channels: normaliseChannels(event, byEvent.get(event) ?? defaultChannels(event)),
      locked: isLockedNotification(event),
    })),
    quietHoursStart: pref?.quietHoursStart ?? '22:00',
    quietHoursEnd: pref?.quietHoursEnd ?? '07:00',
    weekendMode: weekendMode(pref?.weekendMode ?? 'urgent_only'),
    travelModeUntil: pref?.travelModeUntil?.toISOString().slice(0, 10) ?? null,
    briefEnabled: pref?.briefEnabled ?? false,
    briefTime: pref?.briefTime ?? '07:30',
    eveningSummary: pref?.eveningSummary ?? false,
    devices: subs.map((s) => ({
      id: s.id,
      label: s.label ?? 'Browser',
      addedAt: s.createdAt.toISOString(),
      lastUsedAt: s.lastUsedAt?.toISOString() ?? null,
      endpointHash: endpointHash(s.endpoint),
    })),
    pushAvailable: pushConfigured(),
  }
}

export interface PreferencesInput {
  events: Array<{ event: PreferenceEvent; channels: DeliveryChannelName[] }>
  quietHoursStart: string
  quietHoursEnd: string
  weekendMode: PreferencesPage['weekendMode']
  travelModeUntil: string | null
  briefEnabled: boolean
  briefTime: string
  eveningSummary: boolean
}

export class PreferenceError extends Error {}

/**
 * Saves the page in one transaction. A locked event may be sent back only as it is (every channel on); any
 * other set for it is refused with the safe message. Returns the rows that changed, for the audit.
 */
export async function savePreferences(
  tx: Prisma.TransactionClient,
  userId: string,
  input: PreferencesInput
): Promise<{ changed: Array<{ event: string; before: string[]; after: string[] }> }> {
  const saved = await tx.notificationPreference.findMany({
    where: { userId },
    select: { event: true, channels: true },
  })
  const before = new Map(saved.map((s) => [s.event as string, s.channels as string[]]))
  const changed: Array<{ event: string; before: string[]; after: string[] }> = []
  for (const { event, channels } of input.events) {
    const after = normaliseChannels(event, channels)
    const was = normaliseChannels(
      event,
      (before.get(event) ?? defaultChannels(event)) as DeliveryChannelName[]
    )
    if (isLockedNotification(event)) {
      if (normaliseChannels('', channels).join() !== after.join())
        throw new PreferenceError(refuseChange(event) ?? 'This safety alert is always on')
      continue
    }
    if (after.join() === was.join() && before.has(event)) continue
    await tx.notificationPreference.upsert({
      where: { userId_event: { userId, event } },
      create: { userId, event, channels: after, channel: summaryChannel(after), locked: false },
      update: { channels: after, channel: summaryChannel(after) },
    })
    if (after.join() !== was.join()) changed.push({ event, before: was, after })
  }
  const pref = {
    quietHoursStart: input.quietHoursStart,
    quietHoursEnd: input.quietHoursEnd,
    weekendMode: input.weekendMode,
    travelModeUntil: input.travelModeUntil
      ? new Date(`${input.travelModeUntil}T23:59:59+04:00`)
      : null,
    briefEnabled: input.briefEnabled,
    briefTime: input.briefTime,
    eveningSummary: input.eveningSummary,
  }
  await tx.userPreference.upsert({
    where: { userId },
    create: { userId, ...pref },
    update: pref,
  })
  return { changed }
}
