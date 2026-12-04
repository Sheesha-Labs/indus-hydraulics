/**
 * Notification preferences (S30-T02, board 181, C43): which channels each event reaches a person on, the safety
 * events nobody can switch off, and the drawn defaults. Pure; the database CHECK
 * `notification_preference_forced_channels_not_off` enforces the locked rule a second time.
 */

export const DELIVERY_CHANNELS = ['in_app', 'push', 'email', 'brief_only', 'off'] as const
export type DeliveryChannelName = (typeof DELIVERY_CHANNELS)[number]

/** Board 181's columns, in order. */
export const CHANNEL_LABELS: Readonly<Record<DeliveryChannelName, string>> = {
  in_app: 'In-app',
  push: 'Phone push',
  email: 'Email',
  brief_only: 'Brief only',
  off: 'Off',
}

/** Safety alerts: always in-app, push, email and the brief; never off (architecture §4.11). */
export const LOCKED_NOTIFICATION_EVENTS = [
  'bank_detail_change',
  'mailbox_disconnected',
  'assistant_paused',
] as const
export type LockedEvent = (typeof LOCKED_NOTIFICATION_EVENTS)[number]

export function isLockedNotification(event: string): event is LockedEvent {
  return (LOCKED_NOTIFICATION_EVENTS as readonly string[]).includes(event)
}

/** Urgent events push through weekends' "urgent only" and travel mode (never through quiet hours unless locked). */
export const URGENT_EVENTS = [
  ...LOCKED_NOTIFICATION_EVENTS,
  'high_value_enquiry',
  'po_received',
  'tender_deadline',
  'callback_requested',
] as const

export function isUrgentEvent(event: string): boolean {
  return (URGENT_EVENTS as readonly string[]).includes(event)
}

/** Board 181's rows, in order. */
export const PREFERENCE_EVENTS = [
  'new_enquiry',
  'high_value_enquiry',
  'tender_deadline',
  'quote_captured',
  'all_quotes_in',
  'client_replied',
  'po_received',
  'supplier_late',
  'payment_received',
  'callback_requested',
  'bank_detail_change',
  'mailbox_disconnected',
  'assistant_paused',
] as const
export type PreferenceEvent = (typeof PREFERENCE_EVENTS)[number]

export const EVENT_LABELS: Readonly<Record<PreferenceEvent, string>> = {
  new_enquiry: 'New enquiry',
  high_value_enquiry: 'High-value enquiry',
  tender_deadline: 'Tender deadline',
  quote_captured: 'Supplier quote captured',
  all_quotes_in: 'All quotes in',
  client_replied: 'Client replied',
  po_received: 'PO received',
  supplier_late: 'Supplier late',
  payment_received: 'Payment received',
  callback_requested: 'Call-back requested',
  bank_detail_change: 'Bank-detail change',
  mailbox_disconnected: 'Mailbox disconnected',
  assistant_paused: 'Assistant paused',
}

const ALL_ON: readonly DeliveryChannelName[] = ['in_app', 'push', 'email', 'brief_only']

/** Board 181's drawn ticks (also the S30 migration's seed). */
export const DEFAULT_CHANNELS: Readonly<Record<PreferenceEvent, readonly DeliveryChannelName[]>> = {
  new_enquiry: ['in_app', 'brief_only'],
  high_value_enquiry: ['in_app', 'push', 'email'],
  tender_deadline: ['in_app', 'push'],
  quote_captured: ['in_app', 'brief_only'],
  all_quotes_in: ['in_app', 'push'],
  client_replied: ['in_app', 'push'],
  po_received: ['in_app', 'push', 'email'],
  supplier_late: ['brief_only'],
  payment_received: ['in_app', 'email'],
  callback_requested: ['in_app', 'push'],
  bank_detail_change: ALL_ON,
  mailbox_disconnected: ALL_ON,
  assistant_paused: ALL_ON,
}

/** An event with no saved row: its drawn default, or in-app for anything board 181 does not list. */
export function defaultChannels(event: string): readonly DeliveryChannelName[] {
  return (
    (DEFAULT_CHANNELS as Readonly<Record<string, readonly DeliveryChannelName[]>>)[event] ?? [
      'in_app',
    ]
  )
}

const ORDER: readonly DeliveryChannelName[] = ['off', 'brief_only', 'in_app', 'email', 'push']

/**
 * A set chosen on the page, normalised: 'off' alone, or the ticked channels without 'off', in board order. An
 * empty set is 'off'. A locked event always comes back with every channel on.
 */
export function normaliseChannels(
  event: string,
  chosen: readonly DeliveryChannelName[]
): DeliveryChannelName[] {
  if (isLockedNotification(event)) return [...ALL_ON]
  const on = DELIVERY_CHANNELS.filter((c) => c !== 'off' && chosen.includes(c))
  return on.length === 0 ? ['off'] : on
}

/** The single-column summary kept in `notification_preference.channel`: the highest channel chosen. */
export function summaryChannel(channels: readonly DeliveryChannelName[]): DeliveryChannelName {
  let best: DeliveryChannelName = 'off'
  for (const c of channels) if (ORDER.indexOf(c) > ORDER.indexOf(best)) best = c
  return best
}

/** Why a change is refused, or null. Locked events cannot be changed at all. */
export function refuseChange(event: string): string | null {
  return isLockedNotification(event) ? 'This safety alert is always on' : null
}
