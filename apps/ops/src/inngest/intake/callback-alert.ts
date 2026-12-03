import {
  alertPlan,
  announceCallback,
  CALLBACK_CALLED,
  remindCallback,
} from '../../server/intake/callbacks'
import { CALLBACK_CREATED } from '../../server/intake/follow-up'
import { defineOpsFunction, type OpsHandlerContext } from '../define'

/** The run, apart from its registration so the timeline can be tested with a fake step. */
export async function runCallbackAlert({ event, step }: Pick<OpsHandlerContext, 'event' | 'step'>) {
  const id = String(event.data.id)
  const plan = await step.run('plan', () => alertPlan(id))
  if (!plan?.open) return { skipped: 'not open' }
  // S30-T03: "Call-back requested" at once; the dispatcher pushes or emails it.
  await step.run('announce', () => announceCallback(id))
  if (new Date(plan.alertAt).getTime() > Date.now()) await step.sleepUntil('reminder', plan.alertAt)
  const soon = await step.run('remind', () => remindCallback(id, 'soon'))
  if (new Date(plan.dueAt).getTime() > Date.now()) await step.sleepUntil('promise', plan.dueAt)
  const overdue = await step.run('overdue', () => remindCallback(id, 'overdue'))
  return { soon: soon.raised, overdue: overdue.raised }
}

/**
 * ops.callback.alert (S19-T04, board 234): one run per call-back. Raises "Call-back requested" at once (S30), then sleeps until its reminder (the promise less
 * 15 working minutes: "Call-back due in 15 min") and then until the promise ("Call-back overdue"); each step
 * re-reads the call-back and says nothing once a call is logged. Logging an outcome, closing or marking spam sends
 * ops/callback.called, which cancels the run. House lane, one run per call-back; retries 2; exempt from pause (it
 * only reminds people).
 */
export const callbackAlert = defineOpsFunction(
  {
    id: 'ops.callback.alert',
    lane: 'house',
    perKey: { key: 'event.data.id', limit: 1 },
    retries: 2,
    idempotency: 'event.data.id',
    pause: 'exempt',
    cancelOn: [{ event: CALLBACK_CALLED, match: 'data.id' }],
  },
  { event: CALLBACK_CREATED },
  runCallbackAlert
)
