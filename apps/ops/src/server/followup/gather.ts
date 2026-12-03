import 'server-only'
import { replyReferences, type DenyTerm } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { enquiryDenyList } from '../identity/client-bound'
import { replySubject } from '../mail/reply'
import { followUpPlans, parseTouchVersion } from './schedule'

/**
 * What #21 and #22 read for one touch of one sent quotation (S22-T01). The touch comes from the request's
 * sourceVersion "<anchor>:<step>" and is looked up in today's plan, so a stale request (the quotation was won,
 * paused or followed up since) finds no touch and proposes nothing.
 */
export type FollowUpInput = {
  quotationId: string
  quotationNumber: string
  enquiryId: string
  enquiryRef: string
  clientName: string
  clientRef: string | null
  sentAt: string
  status: string
  ownerId: string | null
  ownerName: string | null
  contact: {
    id: string | null
    name: string | null
    firstName: string | null
    phone: string | null
  }
  touch: { anchor: string; step: string; due: string; kind: string; why: string } | null
  cadence: string | null
  /** #22: the quotation's email, to reply in its thread from sales@. */
  thread: {
    mailboxId: string
    mailboxAddress: string
    threadId: string | null
    to: string[]
    cc: string[]
    subject: string
    inReplyTo: string | null
    references: string[]
  } | null
  template: { subject: string; body: string; signedOff: boolean } | null
  deny: DenyTerm[]
}

export async function gatherFollowUp(
  quotationId: string,
  sourceVersion: string | number,
  now = new Date()
): Promise<FollowUpInput> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      id: true,
      number: true,
      status: true,
      sentAt: true,
      sentOutboundId: true,
      enquiryId: true,
      enquiry: {
        select: {
          ref: true,
          clientRef: true,
          ownerId: true,
          owner: { select: { name: true } },
          contact: { select: { id: true, name: true, phone: true } },
          client: { select: { name: true } },
        },
      },
    },
  })
  const parsed = parseTouchVersion(sourceVersion)
  const [plan] = await followUpPlans(now, [quotationId])
  const touch =
    parsed && plan
      ? (plan.touches.find((t) => t.anchor === parsed.anchor && t.step === parsed.step) ?? null)
      : null
  const sent = q.sentOutboundId
    ? await opsDb.outboundEmail.findUnique({
        where: { id: q.sentOutboundId },
        select: {
          mailboxId: true,
          mailbox: { select: { address: true } },
          threadId: true,
          toAddresses: true,
          ccAddresses: true,
          subject: true,
          rfcMessageId: true,
          inReplyToRfcId: true,
        },
      })
    : null
  const [tpl, deny] = await Promise.all([
    opsDb.emailTemplate.findUnique({
      where: { key: 'follow_up_client' },
      select: { subjectTemplate: true, bodyTemplate: true, signoffStatus: true },
    }),
    enquiryDenyList(q.enquiryId),
  ])
  const name = q.enquiry.contact?.name ?? null
  return {
    quotationId: q.id,
    quotationNumber: q.number ?? '',
    enquiryId: q.enquiryId,
    enquiryRef: q.enquiry.ref,
    clientName: q.enquiry.client?.name ?? 'the client',
    clientRef: q.enquiry.clientRef ?? null,
    sentAt: (q.sentAt ?? now).toISOString(),
    status: q.status,
    ownerId: q.enquiry.ownerId,
    ownerName: q.enquiry.owner?.name ?? null,
    contact: {
      id: q.enquiry.contact?.id ?? null,
      name,
      firstName: name ? name.split(/\s+/)[0]! : null,
      phone: q.enquiry.contact?.phone ?? null,
    },
    touch: touch
      ? { anchor: touch.anchor, step: touch.step, due: touch.due, kind: touch.kind, why: touch.why }
      : null,
    cadence: plan?.cadence ?? null,
    thread:
      sent?.mailboxId && sent.mailbox
        ? {
            mailboxId: sent.mailboxId,
            mailboxAddress: sent.mailbox.address,
            threadId: sent.threadId,
            to: sent.toAddresses,
            cc: sent.ccAddresses,
            subject: replySubject(sent.subject),
            inReplyTo: sent.rfcMessageId,
            references: sent.rfcMessageId ? replyReferences([], sent.rfcMessageId) : [],
          }
        : null,
    template: tpl
      ? {
          subject: tpl.subjectTemplate,
          body: tpl.bodyTemplate,
          signedOff: tpl.signoffStatus !== 'awaiting',
        }
      : null,
    deny,
  }
}
