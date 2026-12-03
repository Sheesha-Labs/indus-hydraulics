import 'server-only'
import { opsDb } from '@indus/ops-db'
import { paragraphsHtml } from '../enquiry/client-thread'
import { sendSystemEmail } from '../mail/system-email'
import type { AckWebsiteOut } from '../assistant/actions/ack-website'
import { readIntakeRoute } from './inbox'

/**
 * The visitor email after its five-minute window (S19-T03; called by ops.visitor.mail.send). Sends only when the
 * action still stands (not undone, cancelled or reverted), the route is still 'ops' (a switch back to the website
 * during the window means the website's email acknowledges) and the output says send. One row, one Resend call,
 * idempotency key `visitor:<actionId>`: a repeat is a duplicate, never a second email.
 */
export const VISITOR_MAIL_CANCELLED = 'ops/visitor.mail.cancelled' as const

export type VisitorMailResult =
  | { status: 'sent' | 'failed' | 'suppressed_preview' | 'duplicate'; outboundId: string }
  | { status: 'skipped'; why: string }

export async function sendVisitorMail(actionId: string): Promise<VisitorMailResult> {
  const a = await opsDb.assistantAction.findUnique({
    where: { id: actionId },
    select: { state: true, output: true, subjectType: true, subjectId: true },
  })
  if (!a) return { status: 'skipped', why: 'no such action' }
  if (['undone', 'reverted', 'cancelled', 'rejected', 'failed'].includes(a.state))
    return { status: 'skipped', why: `the action was ${a.state}` }
  const out = (a.output ?? null) as (AckWebsiteOut & { out?: AckWebsiteOut }) | null
  const o = out?.out ?? out
  if (!o?.send || !o.to) return { status: 'skipped', why: 'nothing to send' }
  const route = await readIntakeRoute()
  if (route !== 'ops') return { status: 'skipped', why: `route is ${route}` }
  const r = await sendSystemEmail({
    kind: o.kind,
    to: o.to,
    subject: o.subject,
    text: o.body,
    html: paragraphsHtml(o.body),
    idempotencyKey: `visitor:${actionId}`,
    sender: o.sender,
    links: {
      actionId,
      enquiryId: o.enquiryId,
      contactId: o.contactId,
      subjectType: a.subjectType,
      subjectId: a.subjectId,
    },
  })
  return { status: r.status, outboundId: r.id }
}
