-- S30 (C31, no transaction: ADD VALUE ships ahead of the code that uses it). Apply first, alone.
--   NotificationEvent callback_requested, task_due
--   OutboundKind      notification_email
--   TaskKind          chase, payment_follow_up, inspection, freight_booking
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'callback_requested';
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'task_due';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'notification_email';
ALTER TYPE ops."TaskKind" ADD VALUE IF NOT EXISTS 'chase';
ALTER TYPE ops."TaskKind" ADD VALUE IF NOT EXISTS 'payment_follow_up';
ALTER TYPE ops."TaskKind" ADD VALUE IF NOT EXISTS 'inspection';
ALTER TYPE ops."TaskKind" ADD VALUE IF NOT EXISTS 'freight_booking';
