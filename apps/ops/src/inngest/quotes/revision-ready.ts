import { draftWhenReady } from '../../server/enquiry/revision/ready'
import { defineOpsFunction } from '../define'

/**
 * ops.revision.ready (S23-T01): a client revision was applied, or a supplier quote was confirmed on its own. When
 * every line the revision sent back has a price again, the revision quotation (R<n>) is drafted and priced; with no
 * supplier impact that is at once. House lane, one run per enquiry; a drafted revision is never drafted twice.
 */
export const revisionReady = defineOpsFunction(
  {
    id: 'ops.revision.ready',
    lane: 'house',
    perKey: { key: 'event.data.enquiryId', limit: 1 },
    retries: 2,
    pause: 'wait',
  },
  [{ event: 'ops/enquiry.revision.applied' }, { event: 'ops/quote.confirmed' }],
  async ({ event, step }) => {
    const enquiryId = String((event.data as { enquiryId?: string }).enquiryId ?? '')
    if (!enquiryId) return 'nothing'
    return step.run('draft-when-ready', () => draftWhenReady(enquiryId))
  }
)
