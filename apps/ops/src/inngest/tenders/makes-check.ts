import { opsDb } from '@indus/ops-db'
import { requestAction } from '../../server/assistant/request'
import { TENDER_REQUIREMENTS_EXTRACTED } from '../../server/tenders/plan'
import { defineOpsFunction } from '../define'
import { QUOTE_CONFIRMED } from '../quotes/landed-compute'

/**
 * ops.tender.makes.check (S32-T04, board 175): a confirmed supplier quote on a tender, or requirements read from a
 * tender document (which can bring an approved-make list), asks approved_makes_check for the tender. Not a tender:
 * nothing. House lane, one at a time per enquiry; waits while paused (the action is the Assistant's).
 */
export const tenderMakesCheck = defineOpsFunction(
  {
    id: 'ops.tender.makes.check',
    lane: 'house',
    perKey: { key: 'event.data.enquiryId', limit: 1 },
    retries: 2,
    pause: 'wait',
  },
  [{ event: QUOTE_CONFIRMED }, { event: TENDER_REQUIREMENTS_EXTRACTED }],
  async ({ event, step }) => {
    const enquiryId = String(event.data.enquiryId ?? '')
    if (!enquiryId) return { skipped: 'no enquiry' }
    const tender = await step.run('tender', async () =>
      opsDb.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    )
    if (!tender) return { skipped: 'not a tender' }
    await step.run('request', () =>
      requestAction({
        actionKey: 'approved_makes_check',
        subjectType: 'tender',
        subjectId: tender.id,
        enquiryId,
        trigger: event.name,
        origin: 'live',
        sourceVersion: `${event.name}:${String(event.data.quoteId ?? event.data.documentId ?? '')}:${event.id ?? ''}`,
      })
    )
    return { requested: tender.id }
  }
)
