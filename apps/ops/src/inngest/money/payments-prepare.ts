import { GATE_OPENED } from '../../server/orders/matching'
import { activePoIdsForPayments, prepareDuePayments } from '../../server/money/prepare-due'
import { defineOpsFunction } from '../define'

/**
 * ops.payments.prepare (#32 prepare step, S27-T04, board 204). On the S24 payment gate opening for a PO, and each
 * working-day morning over every active PO: the payments its terms plan are prepared, met triggers recorded and the
 * checks re-run. It never approves or pays (payments.ts and the person-guard trigger refuse it). House lane, one run
 * at a time; skipped while the Assistant is paused.
 */
export const paymentsPrepare = defineOpsFunction(
  {
    id: 'ops.payments.prepare',
    lane: 'house',
    perKey: { key: '"payments-prepare"', limit: 1 },
    retries: 2,
    pause: 'skip',
  },
  [{ event: GATE_OPENED }, { cron: 'TZ=Asia/Dubai 30 7 * * 1-5' }],
  async ({ event, step }) => {
    const one = (event?.data as { supplierPoId?: unknown } | undefined)?.supplierPoId
    const ids =
      typeof one === 'string' ? [one] : await step.run('pos', () => activePoIdsForPayments())
    let prepared = 0
    let triggersMet = 0
    // 25 POs a step: a step stays short, and the daily sweep stays a handful of executions.
    for (let at = 0; at < ids.length; at += 25) {
      const chunk = ids.slice(at, at + 25)
      const r = await step.run(`pos-${at}`, async () => {
        let p = 0
        let t = 0
        for (const id of chunk) {
          const x = await prepareDuePayments(id)
          p += x.prepared.length
          t += x.triggersMet
        }
        return { p, t }
      })
      prepared += r.p
      triggersMet += r.t
    }
    return { pos: ids.length, prepared, triggersMet }
  }
)
