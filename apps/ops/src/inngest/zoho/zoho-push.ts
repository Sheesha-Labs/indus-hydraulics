import { raiseNotification } from '../../server/notify/raise'
import { runZohoPush, ZOHO_PUSH_REQUESTED, type PushType } from '../../server/zoho/push'
import { defineOpsFunction } from '../define'

/**
 * ops.zoho.push (S20-T01): one estimate or contact push per (type, id, version). Dry run until S21
 * (`zoho.push_mode`); live is refused while the connection is read-only. One Zoho function at a time per
 * organisation; a retriable Zoho error (rate limit, network) is thrown so Inngest retries.
 */
export const zohoPush = defineOpsFunction(
  {
    id: 'ops.zoho.push',
    lane: 'house',
    perKey: { key: '"zoho-org"', limit: 1 },
    retries: 3,
    idempotency: 'event.data.type + ":" + event.data.id + ":" + string(event.data.version)',
    pause: 'wait',
  },
  { event: ZOHO_PUSH_REQUESTED },
  async ({ event, step }) => {
    const data = event.data as { type?: unknown; id?: unknown }
    if ((data.type !== 'estimate' && data.type !== 'contact') || typeof data.id !== 'string')
      return { skipped: 'bad_event' }
    const input = { type: data.type as PushType, id: data.id }
    const out = await step.run('push', () => runZohoPush(input))
    // S21-T03: a failed push never blocks or reverses the send; it is a sync error for the Owner.
    if (out.status === 'error')
      await step.run('notify', () =>
        raiseNotification({
          event: 'sync_error',
          severity: 'warning',
          title: `Zoho ${input.type === 'estimate' ? 'estimate' : 'contact'} not pushed`,
          body: `${out.summary}. Settings › Integrations shows the log; push it again from there or fix it in Zoho.`,
          dedupeKey: `zoho:push:${input.type}:${input.id}`,
          actionUrl: '/settings/integrations',
          ...(input.type === 'estimate'
            ? { subjectType: 'quotation' as const, subjectId: input.id }
            : {}),
        })
      )
    return out
  }
)
