import { checkFxForOpenQuotations } from '../../server/pricing/reprice-fx'
import { defineOpsFunction } from '../define'
import { FX_RATES_STORED } from '../fx/fx-fetch'

/**
 * ops.fx.reprice.check (S17-T07, board 161; ADR-18): after the CBUAE rates of a day are stored, every open quotation
 * (draft or awaiting approval, at most 500) is compared with the snapshot it was priced on; a cost currency moved past
 * `fx.repriceThresholdPct` raises ONE "FX moved" card per quotation (the request is idempotent per quotation and rate
 * date) and an in-app notification for the Owner. Reads only, then requests; no connection is held across steps.
 * House lane; skipped while paused (the next stored day checks again).
 */
export const fxRepriceCheck = defineOpsFunction(
  {
    id: 'ops.fx.reprice.check',
    lane: 'house',
    retries: 2,
    pause: 'skip',
  },
  [{ event: FX_RATES_STORED }],
  async ({ event, step }) => {
    const d = event.data as { rateDate?: string }
    const rateDate = d.rateDate ?? new Date().toISOString().slice(0, 10)
    return step.run('check', () => checkFxForOpenQuotations(rateDate))
  }
)
