import 'server-only'
import { fillTemplate, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { changeLineStatus } from '../../enquiry/transition'
import { clientThread } from '../../enquiry/client-thread'
import { enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * `client_line_give_up` (S23-T03, board 170 Branch B; Draft and ask). A line printed "Price to follow" reached its
 * give-up date with no price: the Assistant drafts a short note from sales@ in the client's thread that the line
 * cannot be quoted (template `client_line_regret`, filled by code), with the reverse identifier check (no
 * supplier, cost or margin). Approving sends it and ends the line (regretted, no source found). The other two
 * branches — five more working days, another source — are the person's, on the Overview tab.
 */
export interface GiveUpInput {
  lineId: string
  lineNo: number
  description: string
  status: string
  enquiryId: string
  enquiryRef: string
  quotationNumber: string | null
  giveUpAt: string | null
  thread: {
    mailboxId: string
    mailbox: string
    threadId: string | null
    subject: string
    to: string[]
    inReplyTo: string | null
    references: string[]
  } | null
  contact: { id: string | null; firstName: string | null }
  template: { subject: string; body: string; signedOff: boolean } | null
  deny: Awaited<ReturnType<typeof enquiryDenyList>>
  ownerName: string | null
}

export interface GiveUpOut {
  /** Carried for the effect (it reads nothing from the pool inside its transaction). */
  lineId: string
  lineNo: number
  subject: string
  body: string
  missing: string[]
  identity: ScanHit[]
  money: ScanHit[]
}

async function gather(lineId: string): Promise<GiveUpInput> {
  const l = await opsDb.enquiryLine.findUniqueOrThrow({
    where: { id: lineId },
    select: {
      id: true,
      no: true,
      description: true,
      status: true,
      giveUpAt: true,
      enquiryId: true,
      enquiry: { select: { ref: true, owner: { select: { name: true } } } },
      quotationLines: {
        where: { status: 'price_to_follow', quotation: { sentAt: { not: null } } },
        orderBy: { quotation: { sentAt: 'desc' } },
        take: 1,
        select: { quotation: { select: { number: true } } },
      },
    },
  })
  const [thread, tpl, deny] = await Promise.all([
    clientThread(l.enquiryId),
    opsDb.emailTemplate.findUnique({
      where: { key: 'client_line_regret' },
      select: { subjectTemplate: true, bodyTemplate: true, signoffStatus: true },
    }),
    enquiryDenyList(l.enquiryId),
  ])
  return {
    lineId: l.id,
    lineNo: l.no,
    description: l.description,
    status: l.status,
    enquiryId: l.enquiryId,
    enquiryRef: l.enquiry.ref,
    quotationNumber: l.quotationLines[0]?.quotation.number ?? null,
    giveUpAt: l.giveUpAt?.toISOString().slice(0, 10) ?? null,
    thread:
      thread.mailbox && thread.contact?.email
        ? {
            mailboxId: thread.mailbox.id,
            mailbox: thread.mailbox.address,
            threadId: thread.source?.threadId ?? null,
            subject: thread.source?.subject ?? l.enquiry.ref,
            to: [thread.contact.email],
            inReplyTo: thread.source?.rfcMessageId ?? null,
            references: thread.source?.referencesRfcIds ?? [],
          }
        : null,
    contact: { id: thread.contact?.id ?? null, firstName: thread.contact?.firstName ?? null },
    template: tpl
      ? {
          subject: tpl.subjectTemplate,
          body: tpl.bodyTemplate,
          signedOff: tpl.signoffStatus !== 'awaiting',
        }
      : null,
    deny,
    ownerName: l.enquiry.owner?.name ?? null,
  }
}

const definition: ActionDefinition<GiveUpInput, GiveUpOut> = {
  key: 'client_line_give_up',
  group: 'quotes',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId)
    return {
      input,
      versions: { line: input.status, giveUpAt: input.giveUpAt ?? 'none' },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: (input.thread?.subject ?? input.enquiryRef).replace(/^(\s*re:\s*)+/i, ''),
      quotation_number: input.quotationNumber ?? 'our quotation',
      line_no: String(input.lineNo),
      line_description: input.description,
      owner_name: input.ownerName ?? 'Indus Hydraulics',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: `Re: ${values.original_subject}`, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const scan = scanClientBound(`${subject.text}\n${text}`, input.deny)
    return {
      ok: true,
      out: {
        lineId: input.lineId,
        lineNo: input.lineNo,
        subject: `Re: ${subject.text.replace(/^(\s*re:\s*)+/i, '')}`,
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
    const still = input.status === 'to_follow'
    const checks: Check[] = [
      still
        ? { label: 'The line still has no price', status: 'pass' }
        : { label: 'The line still has no price', status: 'fail', detail: `It is ${input.status}` },
      clean
        ? { label: 'No supplier names, costs or margins', status: 'pass' }
        : {
            label: 'No supplier names, costs or margins',
            status: 'fail',
            detail: [...out.identity, ...out.money].map((h) => h.term).join(', '),
          },
      input.thread
        ? {
            label: 'In the client’s thread, from sales@',
            status: 'pass',
            detail: input.thread.mailbox,
          }
        : {
            label: 'In the client’s thread, from sales@',
            status: 'fail',
            detail: 'No client email or sales mailbox',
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
    const ok = clean && still && !!input.thread && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'note', why: 'The note cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Tell the client line ${input.lineNo} of ${input.enquiryRef} can’t be quoted.`,
      reasons: [
        {
          text: `Line ${input.lineNo} (${input.description}) was sent as “Price to follow”${input.quotationNumber ? ` on ${input.quotationNumber}` : ''} and no price came by ${input.giveUpAt ?? 'the give-up date'}.`,
        },
        {
          text: 'Or give it five more working days, or look for another source, on the Overview tab.',
        },
      ],
      preview: input.thread
        ? {
            mailbox: input.thread.mailbox,
            to: input.thread.to,
            subject: v.out.subject,
            text: v.out.body,
          }
        : null,
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: `Sends from ${input.thread?.mailbox ?? 'sales@'} in 5 minutes, in the client’s thread, and ends line ${input.lineNo}.`,
    }
  },

  async effect(tx, verified, ctx) {
    const input = verified.out
    const l = await tx.enquiryLine.findUniqueOrThrow({
      where: { id: input.lineId },
      select: { status: true },
    })
    if (l.status === 'to_follow')
      await changeLineStatus(tx, {
        lineId: input.lineId,
        to: 'regretted',
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        data: { regretReason: 'no_source_found', giveUpAt: null },
        note: `Line ${input.lineNo} regretted to the client`,
      })
    return { note: `Line ${input.lineNo} regretted to the client`, undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.thread || v.out.missing.length || v.out.identity.length || v.out.money.length)
      return null
    return {
      kind: 'regret',
      mailboxId: input.thread.mailboxId,
      to: input.thread.to,
      subject: v.out.subject,
      bodyHtml: v.out.body
        .split(/\n{2,}/)
        .map(
          (p) =>
            `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
        )
        .join(''),
      bodyText: v.out.body,
      threadId: input.thread.threadId,
      ...(input.thread.inReplyTo
        ? { inReplyToRfcId: input.thread.inReplyTo, referencesRfcIds: input.thread.references }
        : {}),
      enquiryId: input.enquiryId,
      contactId: input.contact.id,
      subjectType: 'enquiry_line',
      subjectId: input.lineId,
    }
  },
}

registerAction(definition)
export default definition
