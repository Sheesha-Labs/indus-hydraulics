import { localDateKey } from '../calendar/zoned'

/**
 * The notification centre's pure rules (S30-T01, board 180): which tab a row belongs to, which group it falls
 * in, its tone and its one action. The server reads rows; these decide how they are shown.
 */

export type NotificationTabKey = 'all' | 'needs_you' | 'done_for_you'
export type NotificationGroup = 'now' | 'today' | 'earlier'
export type NotificationTone = 'bad' | 'warn' | 'ok' | 'n'
export type NotificationSeverityName = 'info' | 'warning' | 'urgent' | 'critical'

/** Board 180: every row has exactly one action, and it is one of these. */
export const ACTION_LABELS = ['Review', 'Approve', 'Call', 'Open', 'Decide'] as const
export type ActionLabel = (typeof ACTION_LABELS)[number]

/** Rows raised for things the Assistant completed are created already resolved with this reason. */
export const DONE_BY_ASSISTANT = 'done_by_assistant'

const DEFAULT_ACTION: Readonly<Record<string, ActionLabel>> = {
  new_enquiry: 'Open',
  high_value_enquiry: 'Open',
  tender_deadline: 'Open',
  quote_captured: 'Review',
  all_quotes_in: 'Open',
  client_replied: 'Open',
  po_received: 'Review',
  supplier_late: 'Open',
  payment_received: 'Open',
  bank_detail_change: 'Call',
  assistant_paused: 'Open',
  mailbox_disconnected: 'Open',
  callback_overdue: 'Call',
  callback_requested: 'Call',
  fresh_link_requested: 'Review',
  document_expiring: 'Open',
  sync_error: 'Open',
  budget_threshold: 'Decide',
  action_failed: 'Review',
  fx_moved: 'Review',
  quotation_viewed: 'Open',
  payment_advice_uploaded: 'Review',
  intake_not_reaching: 'Open',
  task_due: 'Open',
  // S36: system states.
  ai_provider_unavailable: 'Open',
  zoho_sync_failing: 'Open',
  fx_stale: 'Open',
  send_needs_decision: 'Decide',
  job_finished: 'Open',
  other: 'Open',
}

export function isActionLabel(value: string | null | undefined): value is ActionLabel {
  return value != null && (ACTION_LABELS as readonly string[]).includes(value)
}

/** The row's one action: the stored label when it is one of the five, else the event's default. */
export function actionLabelOf(event: string, stored?: string | null): ActionLabel {
  return isActionLabel(stored) ? stored : (DEFAULT_ACTION[event] ?? 'Open')
}

export interface FeedRowInput {
  severity: NotificationSeverityName
  resolvedAt: Date | null
  resolvedReason: string | null
  urgent?: boolean
}

/** Needs you: open rows; Done for you: what the Assistant finished; All: everything. */
export function notificationTabsOf(row: FeedRowInput): NotificationTabKey[] {
  if (row.resolvedReason === DONE_BY_ASSISTANT) return ['all', 'done_for_you']
  return row.resolvedAt ? ['all'] : ['all', 'needs_you']
}

/** Resolved rows are greyed (n); open ones take their severity. */
export function notificationToneOf(row: FeedRowInput): NotificationTone {
  if (row.resolvedReason === DONE_BY_ASSISTANT) return 'ok'
  if (row.resolvedAt) return 'n'
  if (row.urgent || row.severity === 'critical' || row.severity === 'urgent') return 'bad'
  return row.severity === 'warning' ? 'warn' : 'n'
}

/** Now (< 1 h) · Today (same Dubai day) · Earlier. */
export function notificationGroupOf(
  at: Date,
  now: Date,
  timeZone = 'Asia/Dubai'
): NotificationGroup {
  if (now.getTime() - at.getTime() < 3_600_000) return 'now'
  return localDateKey(at, timeZone) === localDateKey(now, timeZone) ? 'today' : 'earlier'
}

export const GROUP_LABELS: Readonly<Record<NotificationGroup, string>> = {
  now: 'Now',
  today: 'Today',
  earlier: 'Earlier',
}
