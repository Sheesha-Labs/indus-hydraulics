import 'server-only'
import { fillTemplate, replyReferences, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { scanClientBound } from '../../identity/client-bound'
import { replySubject } from '../../mail/reply'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * `supplier_not_chosen_notice` (S22-T04/T05; board 69 step 05, board 29): a short note from purchase@ in the RFQ
 * thread to a supplier whose quote was not selected, when the enquiry is won with others or lost. Draft and ask,
 * never above it. The `supplier_not_chosen` template filled by code; checked so it never names the client or the
 * winner and carries no price (anyone's). The send gate runs the identifier check on the exact bytes as for every
 * supplier-bound email.
 */
export interface NotChosenInput {
  quoteId: string
  enquiryId: string
  rfqRef: string
  supplierName: string
  contact: { id: string | null; email: string | null; firstName: string | null }
  mailbox: { id: string; address: string } | null
  thread: { id: string; subject: string; rfcMessageId: string | null } | null
  deny: Array<{ term: string; kind: string }>
  template: { subject: string; body: string; signedOff: boolean } | null
  ownerName: string | null
}

export interface NotChosenOut {
  subject: string
  body: string
  missing: string[]
  identity: ScanHit[]
  money: ScanHit[]
}

async function gather(quoteId: string): Promise<NotChosenInput> {
  const q = await opsDb.supplierQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: {
      id: true,
      enquiryId: true,
      enquiry: {
        select: { client: { select: { name: true } }, owner: { select: { name: true } } },
      },
      recipient: {
        select: {
          contact: { select: { id: true, email: true, name: true } },
          supplier: { select: { name: true } },
          rfq: { select: { ref: true } },
          threadId: true,
          outboundId: true,
        },
      },
    },
  })
  const r = q.recipient
  const [mailbox, sent, tpl] = await Promise.all([
    opsDb.mailbox.findFirst({
      where: { role: 'supplier', status: { in: ['live', 'behind'] } },
      select: { id: true, address: true },
    }),
    r?.outboundId
      ? opsDb.outboundEmail.findUnique({
          where: { id: r.outboundId },
          select: { subject: true, rfcMessageId: true },
        })
      : null,
    opsDb.emailTemplate.findUnique({
      where: { key: 'supplier_not_chosen' },
      select: { subjectTemplate: true, bodyTemplate: true, signoffStatus: true },
    }),
  ])
  const client = q.enquiry.client?.name ?? null
  return {
    quoteId: q.id,
    enquiryId: q.enquiryId,
    rfqRef: r?.rfq.ref ?? '',
    supplierName: r?.supplier.name ?? 'the supplier',
    contact: {
      id: r?.contact?.id ?? null,
      email: r?.contact?.email ?? null,
      firstName: r?.contact?.name?.split(/\s+/)[0] ?? null,
    },
    mailbox,
    thread: r?.threadId
      ? {
          id: r.threadId,
          subject: replySubject(sent?.subject ?? r.rfq.ref),
          rfcMessageId: sent?.rfcMessageId ?? null,
        }
      : null,
    // Never the client's name in a note to a supplier.
    deny: client ? [{ term: client, kind: 'client name' }] : [],
    template: tpl
      ? {
          subject: tpl.subjectTemplate,
          body: tpl.bodyTemplate,
          signedOff: tpl.signoffStatus !== 'awaiting',
        }
      : null,
    ownerName: q.enquiry.owner?.name ?? null,
  }
}

const definition: ActionDefinition<NotChosenInput, NotChosenOut> = {
  key: 'supplier_not_chosen_notice',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId)
    return {
      input,
      versions: { quote: input.quoteId, template: input.template?.body.length ?? -1 },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: input.thread?.subject ?? `Re: ${input.rfqRef}`,
      rfq_ref: input.rfqRef,
      owner_name: input.ownerName ?? 'Indus Hydraulics',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: values.original_subject, missing: [] as string[] }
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
        missing: [...new Set([...subject.missing, ...body.missing])],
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
    const ready = !!input.mailbox && !!input.contact.email && !!input.thread
    const checks: Check[] = [
      clean
        ? { label: 'No client name and no prices', status: 'pass' }
        : {
            label: 'No client name and no prices',
            status: 'fail',
            detail: [...out.identity, ...out.money].map((h) => h.term).join(', '),
          },
      ready
        ? {
            label: 'In the RFQ thread, from purchase@',
            status: 'pass',
            detail: input.mailbox!.address,
          }
        : {
            label: 'In the RFQ thread, from purchase@',
            status: 'fail',
            detail: 'No RFQ email or purchase mailbox to reply from',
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
    const ok = clean && ready && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'note', why: 'The note cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Tell ${input.supplierName} their offer on ${input.rfqRef} was not chosen this time.`,
      reasons: [
        {
          text: 'The enquiry was closed with other suppliers, or lost. A short note keeps the relationship.',
        },
      ],
      preview:
        input.mailbox && input.contact.email
          ? {
              mailbox: input.mailbox.address,
              to: [input.contact.email],
              subject: v.out.subject,
              text: v.out.body,
            }
          : null,
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: `Sends from ${input.mailbox?.address ?? 'purchase@'} in 5 minutes, in the RFQ thread.`,
    }
  },

  async effect() {
    return { note: 'Not-chosen note sent', undoable: false }
  },

  async approvalCheck(email, request) {
    const input = await gather(request.subjectId)
    const s = scanClientBound(`${email.subject}\n${email.body}`, input.deny)
    if (s.identity.length)
      return `The note names the client (${s.identity.map((h) => h.term).join(', ')}).`
    if (s.money.length) return 'The note carries a price.'
    return null
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.mailbox || !input.contact.email || !input.thread || v.out.missing.length) return null
    if (v.out.identity.length || v.out.money.length) return null
    return {
      kind: 'supplier_not_chosen',
      mailboxId: input.mailbox.id,
      to: [input.contact.email],
      subject: v.out.subject,
      bodyHtml: v.out.body
        .split(/\n{2,}/)
        .map(
          (p) =>
            `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
        )
        .join(''),
      bodyText: v.out.body,
      threadId: input.thread.id,
      ...(input.thread.rfcMessageId
        ? {
            inReplyToRfcId: input.thread.rfcMessageId,
            referencesRfcIds: replyReferences([], input.thread.rfcMessageId),
          }
        : {}),
      enquiryId: input.enquiryId,
      contactId: input.contact.id,
      subjectType: 'supplier_quote',
      subjectId: input.quoteId,
    }
  },
}

registerAction(definition)
export default definition
