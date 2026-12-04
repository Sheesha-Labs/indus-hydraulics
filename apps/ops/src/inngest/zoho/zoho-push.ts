import { enqueueZohoPush, runPushItem, ZOHO_PUSH_REQUESTED } from '../../server/zoho/outbox'
import { pushOne } from '../../server/zoho/push-documents'
import { defineOpsFunction } from '../define'

/**
 * ops.zoho.push (S20-T01; S27-T01 the outbox). Runs one zoho_push_item: claim, push, then done, a retry at the
 * backoff, or an error a person fixes ("Fix mapping · retry" on board 205). An event from before the outbox
 * ({ type, id, version }: the S21 estimate after a quotation leaves) is first written to the outbox, so it is retried
 * and logged like every other push. One Zoho function at a time per organisation; the claim is a conditional update,
 * so a repeated event runs nothing twice. A failed push never blocks or reverses a send (S21-T03).
 */
export const zohoPush = defineOpsFunction(
  {
    id: 'ops.zoho.push',
    lane: 'house',
    perKey: { key: '"zoho-org"', limit: 1 },
    retries: 0,
    pause: 'wait',
  },
  { event: ZOHO_PUSH_REQUESTED },
  async ({ event, step }) => {
    const data = event.data as { itemId?: unknown; type?: unknown; id?: unknown; version?: unknown }
    const itemId = typeof data.itemId === 'string' ? data.itemId : null
    if (!itemId) {
      if ((data.type !== 'estimate' && data.type !== 'contact') || typeof data.id !== 'string')
        return { skipped: 'bad_event' }
      const legacy = {
        kind: data.type as 'estimate' | 'contact',
        localId: data.id,
        version: typeof data.version === 'number' ? data.version : 1,
      }
      // Writing the row asks this function again with the item id; this run stops here.
      await step.run('enqueue', () => enqueueZohoPush(legacy))
      return { enqueued: true }
    }
    const id = itemId
    return step.run('push', () => runPushItem(id, pushOne))
  }
)
