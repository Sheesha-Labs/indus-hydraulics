import {
  deliverEmail,
  deliverPush,
  holdOf,
  markHeld,
  planDispatch,
  stillWanted,
} from '../../server/notify/dispatch'
import { NOTIFICATION_CREATED } from '../../server/notify/raise'
import { defineOpsFunction, type OpsHandlerContext } from '../define'

/** The run, apart from its registration so the timeline can be tested with a fake step. */
export async function runNotifyDispatch({
  event,
  step,
}: Pick<OpsHandlerContext, 'event' | 'step'>) {
  const id = String(event.data.notificationId)
  const plan = await step.run('plan', () => planDispatch(id))
  if (!plan) return { skipped: 'resolved, read or gone' }
  const out: Record<string, unknown> = {}
  if (plan.push === 'now') out.push = await step.run('push', () => deliverPush(id))
  if (plan.email === 'now') out.email = await step.run('email', () => deliverEmail(id))
  const hold = holdOf(plan)
  if (!hold) return out
  await step.run('hold', () => markHeld(id, hold))
  await step.sleepUntil('quiet-hours', hold)
  if (!(await step.run('recheck', () => stillWanted(id)))) return { ...out, held: 'skipped' }
  if (plan.push !== 'now' && plan.push !== 'none')
    out.push = await step.run('push-held', () => deliverPush(id))
  if (plan.email !== 'now' && plan.email !== 'none')
    out.email = await step.run('email-held', () => deliverEmail(id))
  return out
}

/**
 * ops.notify.dispatch (S30-T03, board 181): one run per delivered notification row. Routes it by the person's
 * channels, quiet hours, weekend mode and travel mode (ops-core `routeNotification`); pushes and emails now, or
 * holds to the quiet end and delivers then unless it was resolved or read meanwhile. The locked safety alerts
 * always go at once. Live lane, one run per person at a time; exempt from pause (it only tells people).
 */
export const notifyDispatch = defineOpsFunction(
  {
    id: 'ops.notify.dispatch',
    lane: 'live',
    perKey: { key: 'event.data.userId', limit: 1 },
    retries: 3,
    idempotency: 'event.id',
    pause: 'exempt',
  },
  { event: NOTIFICATION_CREATED },
  runNotifyDispatch
)
