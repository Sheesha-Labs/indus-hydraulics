import { localDateKey, wallTime } from '@indus/ops-core'
import { fetchCbuae, type FxSlot } from '../../server/fx/fetch'
import { requestAction } from '../../server/assistant/request'
import { emitEvent } from '../emit'
import { defineOpsFunction } from '../define'

/**
 * ops.fx.fetch (S15-T02, ADR-18, C32): the Central Bank's daily rates at 06:00 Asia/Dubai on weekdays, retried at
 * 08:00 and 10:00 only while today's rate is not stored; UAE holidays skipped. A stored day emits
 * `ops/fx.rates.stored` (S17 reprices from it) and is logged as the system action update_fx_rates. House lane, one
 * at a time; exempt from pause (it only reads a public page and records it).
 */
export const FX_RATES_STORED = 'ops/fx.rates.stored' as const

function slotOf(now: Date): FxSlot {
  const h = wallTime(now, 'Asia/Dubai').hour
  return h < 8 ? '06' : h < 10 ? '08' : '10'
}

export const fxFetch = defineOpsFunction(
  { id: 'ops.fx.fetch', lane: 'house', retries: 2, pause: 'exempt' },
  // S34-T05: "Fetch now" on board 218 sends ops/fx.fetch.requested (deduplicated per hour).
  [{ cron: 'TZ=Asia/Dubai 0 6,8,10 * * 1-5' }, { event: 'ops/fx.fetch.requested' }],
  async ({ step }) => {
    const now = new Date()
    const out = await step.run('fetch', () => fetchCbuae(slotOf(now), { now }))
    if (out.status === 'stored') {
      await step.run('log', () =>
        requestAction({
          actionKey: 'update_fx_rates',
          subjectType: 'settings',
          subjectId: out.attemptId,
          trigger: 'fx.fetch',
          origin: 'live',
          sourceVersion: `${out.rateDate}:${localDateKey(now, 'Asia/Dubai')}`,
        })
      )
      await step.run('emit', () =>
        emitEvent({
          name: FX_RATES_STORED,
          id: `fx-stored:${out.rateDate}`,
          data: { rateDate: out.rateDate, currencies: out.stored },
        })
      )
    }
    return out
  }
)
