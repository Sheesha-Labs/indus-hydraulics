import 'server-only'
import { fillTemplate, replyReferences, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { checkSupplierBound } from '../../identity/supplier-bound'
import { writeTracked } from '../write-tracked'
import { replySubject } from '../../mail/reply'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Action #23 ask suppliers to hold prices (catalogue key `ask_price_hold`, S23-T05, board 65; Draft and ask). A short
 * email from purchase@ in the supplier's own RFQ thread (a single Re:): their quote reference and date, their part
 * numbers and descriptions only, and the date we need the prices held to, from template `supplier_hold_request`
 * filled by code (no model in this version: the facts are code-filled and the tone is the template's). The
 * identifier check keeps every client's identity out. sourceVersion `hold:<date>` is the request; `reminder:<date>`
 * the one reminder (template `supplier_hold_reminder`) after N working days without an answer.
 *
 * Approving sends it and marks the quote holdStatus "asked" with the date asked and the date wanted.
 */
export interface HoldInput {
  supplierQuoteId: string
  enquiryId: string
  supplierName: string
  supplierRef: string | null
  quoteDate: string | null
  holdUntil: string
  reminder: boolean
  lines: Array<{ partNo: string | null; description: string | null }>
  contact: { id: string | null; email: string | null; firstName: string | null }
  mailbox: { id: string; address: string } | null
  thread: { id: string; subject: string; rfcMessageId: string | null } | null
  template: { subject: string; body: string; signedOff: boolean } | null
  ownerName: string | null
  holdStatus: string
}

export interface HoldOut {
  supplierQuoteId: string
  holdUntil: string
  subject: string
  body: string
  missing: string[]
  hits: ScanHit[]
}

const LONG = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

async function gather(supplierQuoteId: string, sourceVersion: string): Promise<HoldInput> {
  const [mode, date] = String(sourceVersion).split(':')
  const q = await opsDb.supplierQuote.findUniqueOrThrow({
    where: { id: supplierQuoteId },
    select: {
      id: true,
      enquiryId: true,
      supplierRef: true,
      quoteDate: true,
      holdStatus: true,
      supplier: { select: { name: true } },
      enquiry: { select: { owner: { select: { name: true } } } },
      lines: {
        where: { unitPrice: { not: null } },
        select: { offeredPartNo: true, supplierItemNo: true, offeredDescription: true },
        take: 40,
      },
      recipient: {
        select: {
          threadId: true,
          outboundId: true,
          contact: { select: { id: true, email: true, name: true } },
          rfq: { select: { ref: true } },
        },
      },
    },
  })
  const r = q.recipient
  const reminder = mode === 'reminder'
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
      where: { key: reminder ? 'supplier_hold_reminder' : 'supplier_hold_request' },
      select: { subjectTemplate: true, bodyTemplate: true, signoffStatus: true },
    }),
  ])
  return {
    supplierQuoteId: q.id,
    enquiryId: q.enquiryId,
    supplierName: q.supplier.name,
    supplierRef: q.supplierRef,
    quoteDate: q.quoteDate?.toISOString().slice(0, 10) ?? null,
    holdUntil: date ?? '',
    reminder,
    lines: q.lines.map((l) => ({
      partNo: l.offeredPartNo ?? l.supplierItemNo ?? null,
      description: l.offeredDescription,
    })),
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
    template: tpl
      ? {
          subject: tpl.subjectTemplate,
          body: tpl.bodyTemplate,
          signedOff: tpl.signoffStatus !== 'awaiting',
        }
      : null,
    ownerName: q.enquiry.owner?.name ?? null,
    holdStatus: q.holdStatus,
  }
}

const definition: ActionDefinition<HoldInput, HoldOut> = {
  key: 'ask_price_hold',
  group: 'after_sending',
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
        hold: input.holdStatus,
        until: input.holdUntil,
        template: input.template?.body.length ?? -1,
      },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: input.thread?.subject ?? 'Your quotation',
      supplier_quote_ref: input.supplierRef ?? 'your quotation',
      quote_date: input.quoteDate ? LONG(input.quoteDate) : 'recently',
      lines_list: input.lines
        .map((l) => `- ${[l.partNo, l.description].filter(Boolean).join(' · ')}`)
        .join('\n'),
      hold_until: input.holdUntil ? LONG(input.holdUntil) : '',
      owner_name: input.ownerName ?? 'Indus Hydraulics',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: values.original_subject, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const check = await checkSupplierBound(`${subject.text}\n${text}`, {
      exempt: [input.supplierName.toLowerCase()],
    })
    return {
      ok: true,
      out: {
        supplierQuoteId: input.supplierQuoteId,
        holdUntil: input.holdUntil,
        subject: subject.text.replace(/^(\s*re:\s*)+/i, 'Re: '),
        body: text,
        missing: [
          ...new Set([
            ...subject.missing,
            ...body.missing,
            ...(input.holdUntil ? [] : ['hold date']),
          ]),
        ],
        hits: check.hits,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const ready = !!input.mailbox && !!input.contact.email && !!input.thread
    const checks: Check[] = [
      out.hits.length
        ? {
            label: 'No client name, reference or part number',
            status: 'fail',
            detail: out.hits.map((h) => h.term).join(', '),
          }
        : { label: 'No client name, reference or part number', status: 'pass' },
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
    const ok = !out.hits.length && ready && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The request cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: input.reminder
        ? `Remind ${input.supplierName} to confirm their prices hold to ${v.out.holdUntil}.`
        : `Ask ${input.supplierName} to hold their prices to ${v.out.holdUntil}.`,
      reasons: [
        {
          text: `Their offer${input.supplierRef ? ` ${input.supplierRef}` : ''} lapses before the client decides. The client is never asked about validity.`,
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
      onApproveText: `Sends from ${input.mailbox?.address ?? 'purchase@'} in the RFQ thread${input.reminder ? '' : '; a reminder follows if there is no reply'}.`,
    }
  },

  async effect(tx, verified, ctx) {
    const o = verified.out
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'supplier_quote',
        subjectId: o.supplierQuoteId,
        changes: [{ field: 'holdStatus', before: null, after: 'asked', kind: 'supplier' }],
        note: `Asked to hold prices to ${o.holdUntil}`,
      },
      (t) =>
        t.supplierQuote.update({
          where: { id: o.supplierQuoteId },
          data: {
            holdStatus: 'asked',
            holdRequestedAt: new Date(),
            ...(o.holdUntil ? { holdRequestedUntil: new Date(`${o.holdUntil}T00:00:00Z`) } : {}),
          },
        })
    )
    return { note: `Asked to hold prices to ${o.holdUntil}`, undoable: false }
  },

  async approvalCheck(email, request) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    const c = await checkSupplierBound(`${email.subject}\n${email.body}`, {
      exempt: [input.supplierName.toLowerCase()],
    })
    return c.passed ? null : `The email names a client (${c.hits.map((h) => h.term).join(', ')}).`
  },

  outbound(v, input): OutboundDraft | null {
    if (
      !input.mailbox ||
      !input.contact.email ||
      !input.thread ||
      v.out.missing.length ||
      v.out.hits.length
    )
      return null
    return {
      kind: 'supplier_hold_request',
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
      subjectId: input.supplierQuoteId,
    }
  },
}

registerAction(definition)
export default definition
