import { sendVisitorMail, VISITOR_MAIL_CANCELLED } from '../../server/intake/ack'
import { VISITOR_MAIL_REQUESTED } from '../../server/assistant/actions/ack-website'
import { defineOpsFunction } from '../define'

/**
 * ops.visitor.mail.send (S19-T03, C26): a website visitor's acknowledgement or call-back email from the system
 * sender (Resend). Waits out the five-minute window first (an undo, or a call-back merging into an RFQ, cancels
 * it), re-checks, then sends once with idempotency key `visitor:<actionId>`. retries 0: never resent
 * automatically (ADR-07). Live lane; pause waits.
 */
export const visitorMailSend = defineOpsFunction(
  {
    id: 'ops.visitor.mail.send',
    lane: 'live',
    retries: 0,
    idempotency: 'event.data.actionId',
    pause: 'wait',
    cancelOn: [{ event: VISITOR_MAIL_CANCELLED, match: 'data.actionId' }],
  },
  { event: VISITOR_MAIL_REQUESTED },
  async ({ event, step }) => {
    await step.sleep('undo-window', '5m')
    return step.run('send', () => sendVisitorMail(String(event.data.actionId)))
  }
)
