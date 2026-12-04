import { ZOHO_OBJECT_CHANGED } from '../../app/api/zoho/webhook/route'
import { zohoReady } from '../../server/zoho/poll'
import { reconcileBatch, reconcileObject, reconcileTargets } from '../../server/zoho/reconcile'
import { defineOpsFunction } from '../define'

/**
 * ops.zoho.object.changed (S27-T01): a Zoho Books workflow webhook said an object changed; it is re-read from Zoho
 * (polling stays the truth). A pushed document edited in Zoho is flagged, never overwritten; a customer payment is
 * mirrored and matched. One Zoho function at a time per organisation.
 */
export const zohoObjectChanged = defineOpsFunction(
  {
    id: 'ops.zoho.object.changed',
    lane: 'house',
    perKey: { key: '"zoho-org"', limit: 1 },
    retries: 3,
    pause: 'exempt',
  },
  { event: ZOHO_OBJECT_CHANGED },
  async ({ event, step }) => {
    const d = event.data as { module?: unknown; id?: unknown }
    if (typeof d.module !== 'string' || typeof d.id !== 'string') return { skipped: 'bad_event' }
    const zohoModule = d.module as Parameters<typeof reconcileObject>[0]
    const id = d.id
    const ready = await step.run('ready', () => zohoReady())
    if (!ready) return { skipped: 'not_connected' }
    return step.run('reconcile', () => reconcileObject(zohoModule, id))
  }
)

/**
 * ops.zoho.reconcile (S27-T01): 02:30 Dubai. Every document Ops pushed in the last 400 days is re-read and compared
 * with what was pushed (50 a step, oldest check first, at most 500 a night); a difference is flagged with its diff
 * and KB is told once. Nothing is ever pushed back.
 */
export const zohoReconcile = defineOpsFunction(
  {
    id: 'ops.zoho.reconcile',
    lane: 'house',
    perKey: { key: '"zoho-org"', limit: 1 },
    retries: 2,
    pause: 'exempt',
  },
  { cron: 'TZ=Asia/Dubai 30 2 * * *' },
  async ({ step }) => {
    const ready = await step.run('ready', () => zohoReady())
    if (!ready) return { skipped: 'not_connected' }
    const total = { changed: 0, same: 0, unknown: 0 }
    for (let page = 0; page < 10; page += 1) {
      const r = await step.run(`page-${page}`, async () => {
        const targets = await reconcileTargets(50, page * 50)
        return { n: targets.length, ...(await reconcileBatch(targets)) }
      })
      total.changed += r.changed
      total.same += r.same
      total.unknown += r.unknown
      if (r.n < 50) break
    }
    return total
  }
)
