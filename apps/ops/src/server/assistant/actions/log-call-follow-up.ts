import 'server-only'
import { fillTemplate, salutation } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { paragraphsHtml } from '../../enquiry/client-thread'
import { blockReason, scanClientBound } from '../../identity/client-bound'
import { getSetting } from '../../settings/get'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Action `log_call_follow_up` "After the call" (S19-T04, board 234; NEW ACTION TYPE in the map). When a person
 * logs a call-back that reached the visitor (outcome spoke) with a typed note, the Assistant proposes the
 * follow-up email from sales@ to the visitor, in a new thread: the signed-off `callback_follow_up` template with
 * the interest taken from the note (code, no model). Draft and ask: the catalogue seeds it at Suggest, so it
 * always waits for a person, and nothing is sent without approval; the send goes through the one queue with its
 * five-minute undo.
 *
 * (decision) The lead or enquiry the call becomes is chosen on the after-the-call form itself (the person's own
 * action, converting at once), not on this card: a card that created records on approval would hold the lead
 * hostage to an email decision. The card says what the call became. No voice transcription (§1.5).
 */
export interface FollowUpInput {
  callbackId: string
  name: string
  email: string
  note: string
  status: string
  became: string | null
  mailbox: { id: string; address: string } | null
  contactId: string | null
  enquiryId: string | null
  salutation: string
  companyName: string
  template: { subject: string; body: string } | null
}

export interface FollowUpOut {
  interest: string
  subject: string
  body: string
  missing: string[]
  problem: string | null
}

/** The interest, in the visitor's words where possible: the note's first sentence, without a trailing stop. */
export function interestFrom(note: string): string {
  const first = note
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?;])\s/)[0]!
  return first.replace(/[.!?;:,\s]+$/, '').slice(0, 160) || 'your enquiry'
}

export async function gatherFollowUp(callbackId: string): Promise<FollowUpInput> {
  const cb = await opsDb.callbackRequest.findUniqueOrThrow({
    where: { id: callbackId },
    select: {
      id: true,
      name: true,
      email: true,
      callNotes: true,
      status: true,
      contactId: true,
      enquiryId: true,
      enquiry: { select: { ref: true } },
      lead: { select: { ref: true } },
    },
  })
  const [mailbox, contact, tpl, company] = await Promise.all([
    opsDb.mailbox.findFirst({
      where: { role: 'client', status: 'live' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, address: true },
    }),
    cb.contactId
      ? opsDb.contact.findUnique({
          where: { id: cb.contactId },
          select: { salutation: true, firstName: true, name: true },
        })
      : null,
    opsDb.emailTemplate.findUnique({
      where: { key: 'callback_follow_up' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    getSetting('company.profile'),
  ])
  return {
    callbackId: cb.id,
    name: cb.name,
    email: cb.email,
    note: cb.callNotes ?? '',
    status: cb.status,
    became: cb.lead?.ref ?? cb.enquiry?.ref ?? null,
    mailbox,
    contactId: cb.contactId,
    enquiryId: cb.enquiryId,
    salutation: salutation(contact ?? { name: cb.name }),
    companyName: company.tradingName || company.legalName,
    template: tpl ? { subject: tpl.subjectTemplate, body: tpl.bodyTemplate } : null,
  }
}

export function composeFollowUp(input: FollowUpInput): FollowUpOut {
  const interest = interestFrom(input.note)
  const values = { salutation: input.salutation, interest, company_name: input.companyName }
  const subject = input.template
    ? fillTemplate(input.template.subject, values)
    : { text: '', missing: ['template'] }
  const body = input.template
    ? fillTemplate(input.template.body, values)
    : { text: '', missing: ['template'] }
  // A client-bound email: no supplier, no price (the reverse identity and money scan).
  const problem = blockReason(scanClientBound(`${subject.text}\n${body.text}`, []))
  return {
    interest,
    subject: subject.text,
    body: body.text.replace(/\n{3,}/g, '\n\n').trim(),
    missing: [...new Set([...subject.missing, ...body.missing])],
    problem,
  }
}

const definition: ActionDefinition<FollowUpInput, FollowUpOut> = {
  key: 'log_call_follow_up',
  group: 'enquiries',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gatherFollowUp(request.subjectId)
    return {
      input,
      versions: {
        callback: input.callbackId,
        note: input.note.length,
        status: input.status,
        template: input.template?.body.length ?? -1,
      },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    return {
      ok: true,
      out: composeFollowUp(input),
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      out.missing.length
        ? {
            label: 'Wording from the signed-off template',
            status: 'fail',
            detail: `Missing: ${out.missing.join(', ')}`,
          }
        : { label: 'Wording from the signed-off template', status: 'pass' },
      out.problem
        ? { label: 'No supplier names, prices or margins', status: 'fail', detail: out.problem }
        : { label: 'No supplier names, prices or margins', status: 'pass' },
      input.mailbox
        ? { label: 'New message from sales@', status: 'pass', detail: input.mailbox.address }
        : { label: 'No live sales mailbox', status: 'fail' },
      { label: 'Typed call note (no recording)', status: 'pass' },
    ]
    const ok = !out.missing.length && !out.problem && !!input.mailbox && !!input.email
    return {
      out,
      checks,
      confidence: ok ? 'likely' : 'unsure',
      ...(ok
        ? {}
        : {
            unsure: [
              {
                field: out.missing.length ? 'template' : out.problem ? 'identity' : 'recipient',
                why: out.missing.length
                  ? `The template is missing ${out.missing.join(', ')}`
                  : (out.problem ?? 'No sales mailbox or visitor address'),
              },
            ],
          }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `After the call: follow up with ${input.name} about ${v.out.interest}`,
      reasons: [
        { text: `Call note: “${input.note.replace(/\s+/g, ' ').slice(0, 200)}”` },
        {
          text: input.became
            ? `The call became ${input.became}.`
            : 'The call has not become a lead or an enquiry yet; choose that on the call-back.',
        },
      ],
      preview:
        input.mailbox && input.email
          ? ({
              mailbox: input.mailbox.address,
              to: [input.email],
              subject: v.out.subject,
              text: v.out.body,
            } as Prisma.InputJsonValue)
          : null,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText: `Sends from ${input.mailbox?.address ?? 'sales@'} as a new message, with a 5-minute undo`,
    }
  },

  async effect() {
    return { note: 'Follow-up after the call sent', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (v.out.missing.length || v.out.problem || !input.mailbox || !input.email) return null
    return {
      kind: 'follow_up',
      mailboxId: input.mailbox.id,
      to: [input.email],
      subject: v.out.subject,
      bodyHtml: paragraphsHtml(v.out.body),
      bodyText: v.out.body,
      threadId: null,
      enquiryId: input.enquiryId,
      contactId: input.contactId,
      subjectType: 'callback_request',
      subjectId: input.callbackId,
    }
  },
}

registerAction(definition)
export default definition
