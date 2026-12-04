import 'server-only'
import { fillTemplate, receiptFindings, replyReferences, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { blockReason, enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { replySubject } from '../../mail/reply'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Action #25 acknowledge PO receipt (catalogue key `ack_po_receipt`, S22-T03; Draft and ask). One short receipt from
 * sales@ in the client's PO thread, a single Re:, from the `po_receipt_ack` template filled by code: "Thank you, we
 * have received your purchase order <PO no.> and will confirm it within 1 working day." The terms are confirmed
 * later, on the order acknowledgement: a deterministic check refuses any draft carrying an amount, an Incoterm,
 * payment terms or a delivery promise (here, at approval after edits). The reverse identifier check runs too.
 * Requested by #24 when it opens the PO check (sourceVersion = the check's id).
 */
export interface AckPoInput {
  messageId: string
  poCheckId: string
  enquiryId: string | null
  poNumber: string | null
  mailbox: { id: string; address: string; role: string } | null
  threadId: string
  to: string[]
  cc: string[]
  subject: string
  rfcMessageId: string | null
  contactFirstName: string | null
  ownerName: string | null
  template: { subject: string; body: string; signedOff: boolean } | null
  deny: Awaited<ReturnType<typeof enquiryDenyList>>
}

export interface AckPoOut {
  subject: string
  body: string
  missing: string[]
  terms: Array<{ what: string; text: string }>
  identity: ScanHit[]
  money: ScanHit[]
}

async function gather(messageId: string, poCheckId: string): Promise<AckPoInput> {
  const [m, check, tpl] = await Promise.all([
    opsDb.mailMessage.findUniqueOrThrow({
      where: { id: messageId },
      select: {
        id: true,
        threadId: true,
        fromAddress: true,
        fromName: true,
        ccAddresses: true,
        subject: true,
        rfcMessageId: true,
        mailbox: { select: { id: true, address: true, role: true } },
      },
    }),
    opsDb.poCheck.findUnique({
      where: { id: poCheckId },
      select: {
        enquiryId: true,
        clientPoNumber: true,
        enquiry: { select: { owner: { select: { name: true } } } },
      },
    }),
    opsDb.emailTemplate.findUnique({
      where: { key: 'po_receipt_ack' },
      select: { subjectTemplate: true, bodyTemplate: true, signoffStatus: true },
    }),
  ])
  const contact = await opsDb.contact.findFirst({
    where: { email: { equals: m.fromAddress, mode: 'insensitive' } },
    select: { name: true },
  })
  const name = contact?.name ?? m.fromName ?? null
  return {
    messageId: m.id,
    poCheckId,
    enquiryId: check?.enquiryId ?? null,
    poNumber: check?.clientPoNumber ?? null,
    mailbox: m.mailbox,
    threadId: m.threadId,
    to: [m.fromAddress],
    cc: m.ccAddresses.filter((a) => a.toLowerCase() !== m.mailbox.address.toLowerCase()),
    subject: replySubject(m.subject),
    rfcMessageId: m.rfcMessageId,
    contactFirstName: name ? name.split(/\s+/)[0]! : null,
    ownerName: check?.enquiry.owner?.name ?? null,
    template: tpl
      ? {
          subject: tpl.subjectTemplate,
          body: tpl.bodyTemplate,
          signedOff: tpl.signoffStatus !== 'awaiting',
        }
      : null,
    deny: check ? await enquiryDenyList(check.enquiryId) : [],
  }
}

const definition: ActionDefinition<AckPoInput, AckPoOut> = {
  key: 'ack_po_receipt',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    return {
      input,
      versions: {
        message: input.messageId,
        check: input.poCheckId,
        template: input.template?.body.length ?? -1,
      },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contactFirstName ?? 'Sir or Madam',
      original_subject: input.subject,
      po_number: input.poNumber ?? '',
      owner_name: input.ownerName ?? 'Indus Hydraulics',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: input.subject, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const scan = scanClientBound(`${subject.text}\n${text}`, input.deny)
    return {
      ok: true,
      out: {
        subject: subject.text.replace(/^(\s*re:\s*)+/i, 'Re: '),
        body: text,
        missing: [
          ...new Set([
            ...subject.missing,
            ...body.missing,
            ...(input.poNumber ? [] : ['po_number']),
          ]),
        ],
        terms: receiptFindings(text),
        identity: scan.identity,
        money: scan.money,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const clean = !out.identity.length && !out.money.length
    const noTerms = !out.terms.length
    const inSales = input.mailbox?.role === 'client'
    const checks: Check[] = [
      noTerms
        ? { label: 'Receipt only: no prices, terms or dates', status: 'pass' }
        : {
            label: 'Receipt only: no prices, terms or dates',
            status: 'fail',
            detail: out.terms.map((t) => t.what).join(', '),
          },
      clean
        ? { label: 'No supplier names, costs or margins', status: 'pass' }
        : {
            label: 'No supplier names, costs or margins',
            status: 'fail',
            detail: blockReason({ identity: out.identity, money: out.money }) ?? undefined,
          },
      inSales
        ? {
            label: 'In the client’s PO thread, from sales@',
            status: 'pass',
            detail: input.mailbox!.address,
          }
        : {
            label: 'In the client’s PO thread, from sales@',
            status: 'fail',
            detail: 'The PO did not arrive in the sales mailbox',
          },
      out.missing.length
        ? {
            label: 'Wording from the template',
            status: 'fail',
            detail: `Missing: ${out.missing.join(', ')}`,
          }
        : {
            label: 'Wording from the template',
            status: input.template?.signedOff ? 'pass' : 'warn',
            ...(input.template?.signedOff
              ? {}
              : { detail: 'The template awaits the Owner’s sign-off' }),
          },
    ]
    const ok = noTerms && clean && inSales && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok
        ? {}
        : {
            unsure: [
              {
                field: !noTerms ? 'terms' : !clean ? 'identity' : 'thread',
                why: 'The receipt cannot go as drafted',
              },
            ],
          }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Tell the client we received ${input.poNumber ?? 'their PO'}.`,
      reasons: [
        { text: 'A short receipt now; the terms are confirmed on the order acknowledgement.' },
      ],
      preview: input.mailbox
        ? {
            mailbox: input.mailbox.address,
            to: input.to,
            cc: input.cc,
            subject: v.out.subject,
            text: v.out.body,
          }
        : null,
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: `Sends from ${input.mailbox?.address ?? 'sales@'} in 5 minutes, in the PO’s thread.`,
    }
  },

  async effect() {
    return { note: 'PO receipt sent', undoable: false }
  },

  async approvalCheck(email, request) {
    const t = receiptFindings(email.body)
    if (t.length)
      return `The receipt carries ${t.map((x) => x.what).join(', ')}. The terms go on the order acknowledgement.`
    if (!request.enquiryId) return null
    return blockReason(
      scanClientBound(`${email.subject}\n${email.body}`, await enquiryDenyList(request.enquiryId))
    )
  },

  outbound(v, input): OutboundDraft | null {
    if (
      !input.mailbox ||
      input.mailbox.role !== 'client' ||
      v.out.missing.length ||
      v.out.terms.length
    )
      return null
    if (v.out.identity.length || v.out.money.length) return null
    return {
      kind: 'po_receipt',
      mailboxId: input.mailbox.id,
      to: input.to,
      cc: input.cc,
      subject: v.out.subject,
      bodyHtml: v.out.body
        .split(/\n{2,}/)
        .map(
          (p) =>
            `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
        )
        .join(''),
      bodyText: v.out.body,
      threadId: input.threadId,
      ...(input.rfcMessageId
        ? {
            inReplyToRfcId: input.rfcMessageId,
            referencesRfcIds: replyReferences([], input.rfcMessageId),
          }
        : {}),
      enquiryId: input.enquiryId,
      subjectType: 'mail_message',
      subjectId: input.messageId,
    }
  },
}

registerAction(definition)
export default definition
