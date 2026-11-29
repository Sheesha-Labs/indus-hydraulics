import '../../server/assistant/actions'
import { actionDefinition } from '../../server/assistant/registry'
import { requestAction } from '../../server/assistant/request'
import { prepareRfqDrafts } from '../../server/sourcing/draft-rfq'
import { defineOpsFunction } from '../define'

/**
 * ops.rfq.draft (S12-T04): "Draft N RFQs" on board 134 sends `ops/rfq.draft.requested` per ref. The run drafts one
 * email per supplier (opener, reply-by, RFQ PDF, identifier check; server/sourcing/draft-rfq.ts) and then asks for
 * the Send card (send_supplier_rfqs, board 105/136). Live lane, one run per RFQ at a time; waits while paused.
 */
export const RFQ_DRAFT_REQUESTED = 'ops/rfq.draft.requested' as const

export const rfqDraft = defineOpsFunction(
  {
    id: 'ops.rfq.draft',
    lane: 'live',
    perKey: { key: 'event.data.rfqId', limit: 1 },
    retries: 1,
    pause: 'wait',
  },
  { event: RFQ_DRAFT_REQUESTED },
  async ({ event, step }) => {
    const { rfqId, enquiryId, userId, version } = event.data as {
      rfqId: string
      enquiryId: string
      userId: string | null
      version: string
    }
    const drafted = await step.run('draft', () =>
      prepareRfqDrafts(rfqId, userId ? { kind: 'user', id: userId } : { kind: 'assistant' })
    )
    const card = await step.run('request-card', async () =>
      actionDefinition('send_supplier_rfqs')
        ? requestAction({
            actionKey: 'send_supplier_rfqs',
            subjectType: 'supplier_rfq',
            subjectId: rfqId,
            enquiryId,
            trigger: 'rfq.drafted',
            origin: 'live',
            sourceVersion: `${version}:${drafted.drafts.map((d) => d.outboundId).join('.')}`,
            requestedById: userId,
          })
        : null
    )
    return { rfqRef: drafted.rfqRef, drafts: drafted.drafts.length, card }
  }
)
