import { RESEND_EVENT } from '../../app/api/webhooks/resend/route'
import { recordDelivery } from '../../server/mail/delivery'
import { defineOpsFunction } from '../define'

/**
 * ops.resend.event (S19-T05): a verified Resend delivery event (the webhook only enqueues) applied to its
 * outbound_email row: sent · delayed · delivered · bounced · complained, forward only; a bounce or complaint marks
 * the contact. House lane; retries 3; exempt from pause (it records what already happened).
 */
export const resendEvent = defineOpsFunction(
  { id: 'ops.resend.event', lane: 'house', retries: 3, idempotency: 'event.id', pause: 'exempt' },
  { event: RESEND_EVENT },
  async ({ event, step }) =>
    step.run('record', () =>
      recordDelivery({ type: String(event.data.type), emailId: String(event.data.emailId) })
    )
)
