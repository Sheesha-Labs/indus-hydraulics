import 'server-only'
import { opsDb } from '@indus/ops-db'
import { scheduleSend, type ScheduleResult } from './schedule'

/**
 * A person's retry of a failed or unknown send (S36-T03, board 222): ALWAYS a new outbound row — the same
 * content (with any edits), retryOfId the original, attempt number + 1, idempotency key `<first key>:r<n>`, and a
 * fresh undo window. The whole gate runs again when it is due (pause, mailbox, caps, guardrails, basis, the
 * identifier check on the rebuilt bytes, credit hold). The original row records the decision. A double click
 * finds the same new row by its key. Nothing calls this without a person's click; reconcile never does.
 */
export interface RetryEdits {
  to?: string[]
  dropAttachmentIds?: string[]
  bodyHtml?: string
  contactId?: string | null
}

export type RetryDecision =
  'resent' | 'resent_alternate' | 'sent_as_link' | 'dropped_attachments' | 'fixed_contact'

export async function retryOutbound(
  originalId: string,
  user: { id: string },
  opts: { edits?: RetryEdits; decision?: RetryDecision } = {},
  deps: Parameters<typeof scheduleSend>[1] = {}
): Promise<ScheduleResult> {
  const o = await opsDb.outboundEmail.findUniqueOrThrow({
    where: { id: originalId },
    include: { attachments: { orderBy: { position: 'asc' } } },
  })
  if (
    !['failed', 'unknown'].includes(o.status) &&
    !(o.status === 'sent' && o.deliveryStatus === 'bounced')
  )
    throw new Error('Only a failed, unknown or bounced send can be retried.')
  if (!o.mailboxId) throw new Error('That send has no mailbox.')
  const root = o.idempotencyKey.replace(/:r\d+$/, '')
  const attemptNo = o.attemptNo + 1
  const drop = new Set(opts.edits?.dropAttachmentIds ?? [])
  const r = await scheduleSend(
    {
      idempotencyKey: `${root}:r${attemptNo}`,
      kind: o.kind,
      mailboxId: o.mailboxId,
      to: opts.edits?.to ?? o.toAddresses,
      cc: o.ccAddresses,
      bcc: o.bccAddresses,
      subject: o.subject,
      bodyHtml: opts.edits?.bodyHtml ?? o.bodyHtml,
      bodyText: o.bodyText,
      threadId: o.threadId,
      inReplyToRfcId: o.inReplyToRfcId,
      fromAlias: o.fromAlias,
      attachments: o.attachments
        .filter((a) => !drop.has(a.id))
        .map((a) => ({ fileId: a.fileId, filename: a.filename, documentId: a.documentId })),
      approvedById: user.id,
      basisHash: o.basisHash,
      actionId: o.actionId,
      enquiryId: o.enquiryId,
      companyId: o.companyId,
      contactId: opts.edits?.contactId !== undefined ? opts.edits.contactId : o.contactId,
      subjectType: o.subjectType,
      subjectId: o.subjectId,
      createdById: user.id,
      retryOfId: o.id,
    },
    deps
  )
  if (!r.duplicate) {
    await opsDb.outboundEmail.update({ where: { id: r.outboundId }, data: { attemptNo } })
    await opsDb.outboundEmail.updateMany({
      where: { id: o.id, decision: null },
      data: { decision: opts.decision ?? 'resent', decisionById: user.id, decisionAt: new Date() },
    })
  }
  return r
}
