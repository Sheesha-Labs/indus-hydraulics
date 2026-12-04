import { requestAction } from '../../server/assistant/request'
import {
  bundleVersion,
  recordSupplierQuestions,
  routeSupplierQuestions,
} from '../../server/sourcing/supplier-questions'
import { opsDb } from '@indus/ops-db'
import { answeredQuestionIds, prepareShare } from '../../server/sourcing/answers'
import { requestTqDraft, routeTenderQuestions } from '../../server/tenders/queries'
import { defineOpsFunction } from '../define'

export const RFQ_QUESTION_RECEIVED = 'ops/rfq.question.received' as const

/**
 * ops.rfq.question (S14-T05, board 64): a supplier's reply in an RFQ thread classified as a question. Read the
 * questions (Sonnet, verbatim quotes resolved into the email), pause that supplier's reply-by, then route by the
 * enquiry's toggles: an answer the enquiry already holds is shared back (#15), the rest are bundled for the client
 * (#14). The model step holds no connection. Live lane, one at a time per message. S32-T03: on a tender enquiry the
 * questions become TQs (server/tenders/queries.ts routeTenderQuestions) and tender_query_draft is asked instead.
 */
export const rfqQuestion = defineOpsFunction(
  {
    id: 'ops.rfq.question',
    lane: 'live',
    perKey: { key: 'event.data.messageId', limit: 1 },
    retries: 2,
    pause: 'wait',
  },
  [{ event: RFQ_QUESTION_RECEIVED }, { event: 'ops/rfq.answers.ready' }],
  async ({ event, step }) => {
    // S14-T06: the client answered relayed questions (S09 matching): draft and check the share back, ask the card.
    if (event.name === 'ops/rfq.answers.ready') {
      const enquiryId = String(event.data.enquiryId)
      const ids = await step.run('answered', () => answeredQuestionIds(enquiryId))
      if (!ids.length) return { shared: 0 }
      const prep = await step.run('share-draft', () => prepareShare(enquiryId, ids))
      await step.run('share', () =>
        requestAction({
          actionKey: 'share_client_answers',
          subjectType: 'enquiry',
          subjectId: enquiryId,
          enquiryId,
          trigger: 'client.answered',
          origin: 'live',
          sourceVersion: `share:${prep.version}`,
        })
      )
      return { shared: ids.length }
    }
    const messageId = String(event.data.messageId)
    const rec = await step.run('record', () => recordSupplierQuestions(messageId))
    if (!rec.enquiryId || !rec.recorded.length) return rec
    const enquiryId = rec.enquiryId
    // S32-T03: on a tender the questions become numbered TQs for the buyer (board 174), never a client relay.
    const tender = await step.run(
      'is-tender',
      async () =>
        (await opsDb.enquiry.findUnique({ where: { id: enquiryId }, select: { isTender: true } }))
          ?.isTender ?? false
    )
    if (tender) {
      const tqs = await step.run('tqs', () => routeTenderQuestions(enquiryId, rec.recorded))
      for (const tq of tqs)
        await step.run(`tq-draft-${tq.id}`, () => requestTqDraft(enquiryId, tq.id))
      return { recorded: rec.recorded.length, tqs: tqs.length }
    }
    const routed = await step.run('route', () => routeSupplierQuestions(enquiryId))
    if (routed.answered.length) {
      const ids = await step.run('answered', () => answeredQuestionIds(enquiryId))
      const prep = await step.run('share-draft', () => prepareShare(enquiryId, ids))
      await step.run('share', () =>
        requestAction({
          actionKey: 'share_client_answers',
          subjectType: 'enquiry',
          subjectId: enquiryId,
          enquiryId,
          trigger: 'rfq.question',
          origin: 'live',
          sourceVersion: `share:${prep.version}`,
        })
      )
    }
    if (routed.relay)
      await step.run('relay', async () => {
        const open = await opsDb.supplierQuestion.findMany({
          where: { status: 'received', answerText: null, recipient: { rfq: { enquiryId } } },
          select: { id: true },
        })
        return requestAction({
          actionKey: 'relay_supplier_questions',
          subjectType: 'enquiry',
          subjectId: enquiryId,
          enquiryId,
          trigger: 'rfq.question',
          origin: 'live',
          sourceVersion: bundleVersion(
            'relay',
            open.map((q) => q.id)
          ),
        })
      })
    return { recorded: rec.recorded.length, answered: routed.answered.length, relay: routed.relay }
  }
)
