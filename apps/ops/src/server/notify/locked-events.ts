import { isLockedNotification, LOCKED_NOTIFICATION_EVENTS } from '@indus/ops-core'

/**
 * Notifications nobody can switch off (architecture §4.11, 08-map §8, board 181): a stored "off" preference is
 * ignored for these. The rule lives in ops-core (notify/channels.ts); the CHECK
 * `notification_preference_forced_channels_not_off` (S30) also refuses saving one off.
 */
export const LOCKED_EVENTS = LOCKED_NOTIFICATION_EVENTS

export function isLockedEvent(event: string): boolean {
  return isLockedNotification(event)
}
