import 'server-only'
import { fillTemplate, findValidityChase, NO_VALIDITY_CHASE, type ScanHit } from '@indus/ops-core'
import { gatherFollowUp, type FollowUpInput } from '../../followup/gather'
import { blockReason, enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Action #22 follow-up emails to the client (catalogue key `follow_up_emails`, S22-T01; Draft and ask, never above it
 * under Careful). A short check-in from sales@ in the quotation's own thread (a single Re:, the quotation's To and
 * Cc), from the `follow_up_client` template filled by code: the quotation number and date come from the quotation,
 * never from a model. The fixed rule "never chase validity" is checked three times: here when drafted, at approval
 * (the edited text) and in the send gate (`follow_up` emails). The reverse identifier check keeps supplier names,
 * costs and margins out.
 *
 * (decision) No model in this version: the template says what a follow-up needs to say, deterministically, and the
 * person edits it on the card. A drafting prompt can replace propose() later without changing the checks.
 */
export interface FollowUpEmailOut {
  subject: string
  body: string
  missing: string[]
  validity: Array<{ phrase: string }>
  identity: ScanHit[]
  money: ScanHit[]
}

const DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Dubai',
})

const definition: ActionDefinition<FollowUpInput, FollowUpEmailOut> = {
  key: 'follow_up_emails',
  group: 'after_sending',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',
  requestableOn: ['quotation'],

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gatherFollowUp(request.subjectId, request.sourceVersion)
    return {
      input,
      versions: {
        quotation: input.status,
        touch: input.touch ? `${input.touch.anchor}:${input.touch.step}` : 'none',
        template: input.template?.body.length ?? -1,
      },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const tpl = input.template
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: input.thread?.subject ?? `Re: ${input.quotationNumber}`,
      quotation_number: input.quotationNumber,
      sent_date: DATE.format(new Date(input.sentAt)),
      client_ref_clause: input.clientRef ? ` against your reference ${input.clientRef}` : '',
      owner_name: input.ownerName ?? 'Indus Hydraulics',
    }
    const subject = tpl
      ? fillTemplate(tpl.subject, values)
      : { text: values.original_subject, missing: [] as string[] }
    const body = tpl ? fillTemplate(tpl.body, values) : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const scan = scanClientBound(`${subject.text}\n${text}`, input.deny)
    return {
      ok: true,
      out: {
        subject: subject.text.replace(/^(\s*re:\s*)+/i, 'Re: '),
        body: text,
        missing: [...new Set([...subject.missing, ...body.missing])],
        validity: findValidityChase(text).map((f) => ({ phrase: f.phrase })),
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
    const noChase = !out.validity.length
    const ready = !!input.touch && !!input.thread && input.thread.to.length > 0
    const checks: Check[] = [
      noChase
        ? { label: 'Never about the quotation’s validity', status: 'pass' }
        : {
            label: 'Never about the quotation’s validity',
            status: 'fail',
            detail: out.validity.map((v) => v.phrase).join(', '),
          },
      clean
        ? { label: 'No supplier names, costs or margins', status: 'pass' }
        : {
            label: 'No supplier names, costs or margins',
            status: 'fail',
            detail: blockReason({ identity: out.identity, money: out.money }) ?? undefined,
          },
      input.thread
        ? {
            label: 'In the quotation’s thread, from sales@',
            status: 'pass',
            detail: input.thread.mailboxAddress,
          }
        : {
            label: 'In the quotation’s thread, from sales@',
            status: 'fail',
            detail: 'The quotation’s email was not found',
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
      input.touch
        ? { label: 'A cadence step is due', status: 'pass', detail: input.touch.why }
        : {
            label: 'A cadence step is due',
            status: 'fail',
            detail: 'The quotation was decided, paused or followed up since',
          },
    ]
    const ok = noChase && clean && ready && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok
        ? {}
        : {
            unsure: [
              {
                field: !noChase ? 'validity' : !clean ? 'identity' : 'thread',
                why: !noChase
                  ? NO_VALIDITY_CHASE
                  : !clean
                    ? 'The email names a supplier or a price'
                    : 'Nothing to reply to, or no follow-up due',
              },
            ],
          }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Follow up ${input.quotationNumber} with ${input.contact.name ?? input.clientName}.`,
      reasons: [
        ...(input.touch ? [{ text: `${input.touch.why}.` }] : []),
        { text: 'A check-in only: nothing about validity, expiry or a deadline.' },
      ],
      preview: input.thread
        ? {
            mailbox: input.thread.mailboxAddress,
            to: input.thread.to,
            cc: input.thread.cc,
            subject: v.out.subject,
            text: v.out.body,
          }
        : null,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.out.validity.length ? NO_VALIDITY_CHASE : null,
      onApproveText: `Sends from ${input.thread?.mailboxAddress ?? 'sales@'} in 5 minutes, in the quotation’s thread.`,
    }
  },

  async effect() {
    return { note: 'Follow-up email sent', undoable: false }
  },

  async approvalCheck(email, request) {
    const chase = findValidityChase(email.body)
    if (chase.length)
      return `${NO_VALIDITY_CHASE} Found: ${chase.map((c) => `“${c.phrase}”`).join(', ')}.`
    if (!request.enquiryId) return null
    return blockReason(
      scanClientBound(`${email.subject}\n${email.body}`, await enquiryDenyList(request.enquiryId))
    )
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.thread || !input.thread.to.length || v.out.missing.length || v.out.validity.length)
      return null
    if (v.out.identity.length || v.out.money.length) return null
    return {
      kind: 'follow_up',
      mailboxId: input.thread.mailboxId,
      to: input.thread.to,
      cc: input.thread.cc,
      subject: v.out.subject,
      bodyHtml: v.out.body
        .split(/\n{2,}/)
        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join(''),
      bodyText: v.out.body,
      threadId: input.thread.threadId,
      ...(input.thread.inReplyTo
        ? { inReplyToRfcId: input.thread.inReplyTo, referencesRfcIds: input.thread.references }
        : {}),
      enquiryId: input.enquiryId,
      contactId: input.contact.id,
      subjectType: 'quotation',
      subjectId: input.quotationId,
    }
  },
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

registerAction(definition)
export default definition
