import { afterQuoteConfirmed } from '../../server/quotes/after-confirm'
import { defineOpsFunction } from '../define'

/**
 * ops.landed.compute (S16-T01, C38): a supplier quote was confirmed by the Assistant on its own (the effect runs
 * inside the runner's transaction, so it emits `ops/quote.confirmed` instead of landing in place). Lands every
 * mapped line in AED from the rate locked at capture. A person's confirm lands in the request, after its commit.
 * House lane, one run per enquiry at a time; recomputing unchanged inputs writes nothing.
 */
export const QUOTE_CONFIRMED = 'ops/quote.confirmed' as const

export const landedCompute = defineOpsFunction(
  {
    id: 'ops.landed.compute',
    lane: 'house',
    perKey: { key: 'event.data.enquiryId', limit: 1 },
    retries: 2,
    pause: 'exempt',
  },
  [{ event: QUOTE_CONFIRMED }],
  async ({ event, step }) => {
    const d = event.data as { quoteId: string }
    return step.run('land', () => afterQuoteConfirmed(d.quoteId))
  }
)
