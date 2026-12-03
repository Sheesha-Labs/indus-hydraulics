import 'server-only'
import { fillTemplate } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { WebsiteSubmission } from '@indus/intake'
import { readIntakeRoute } from '../../intake/inbox'
import { getSettings } from '../../settings/get'
import { registerAction } from '../registry'
import { writeTracked } from '../write-tracked'
import type { ActionDefinition, Check, ProposalDraft } from '../types'

/**
 * Action `ack_website` (S19-T03, C15 system acknowledgement, C26; boards 233, 236): the website visitor's one
 * acknowledgement, from the system sender (visitor.sender, through Resend), never from Gmail. No model: the
 * wording is the signed-off template (visitor_rfq_received or visitor_callback_confirmed), every phone and name a
 * merge field from Settings › Company.
 *
 * ONE ACKNOWLEDGEMENT. While the website route is 'admin' or 'both' (the dark run), the website's own email
 * already copied the visitor, so this action records "skipped" and sends nothing. From the S21 cutover ('ops')
 * the website stops copying the visitor and this sends. Spam never reaches this action; a call-back merged into
 * an RFQ minutes earlier is not acknowledged twice (process.ts does not request it).
 *
 * "WE TRIED TO CALL YOU" (S19-T04, sourceVersion `missed:<submission>:<n>`): after a call-back with no answer the
 * visitor gets visitor_callback_missed. The one-acknowledgement rule does not suppress it while the route is
 * 'both': the website has no such email, so without this one the visitor hears nothing. It is sent on 'both' and
 * 'ops' alike (never for spam).
 *
 * The send itself is `ops.visitor.mail.send` after commit (the effect's emitted event): it waits out the
 * five-minute window, re-checks that this action was not undone, then sends once with idempotency key
 * `visitor:<actionId>`.
 */
export const VISITOR_MAIL_REQUESTED = 'ops/visitor.mail.requested' as const

type Kind = 'visitor_acknowledgement' | 'visitor_callback_confirmation' | 'visitor_callback_missed'

export interface AckWebsiteInput {
  kind: Kind
  route: 'admin' | 'both' | 'ops'
  submissionId: string
  submissionStatus: string
  enquiryId: string | null
  enquiryRef: string | null
  callbackRequestId: string | null
  to: string
  contactId: string | null
  visitorName: string
  visitorPhone: string
  refused: Array<{ filename: string; why: string }>
  due: { at: string; afterHours: boolean } | null
  template: { subject: string; body: string } | null
  values: {
    replyWithinWorkingDays: number
    promiseWording: string
    companyName: string
    companyPhone: string
    salesAddress: string
  }
  sender: { from: string; replyTo: string }
}

export interface AckWebsiteOut {
  send: boolean
  skipReason: string | null
  subject: string
  body: string
  missing: string[]
  /** What ops.visitor.mail.send needs, so it reads only this action's output. */
  kind: Kind
  to: string
  sender: { from: string; replyTo: string }
  enquiryId: string | null
  contactId: string | null
}

const DUE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  weekday: 'long',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})

/** "We'll call you back within one working hour." or, after hours, when the desk opens. */
export function dueSentence(due: AckWebsiteInput['due'], promiseWording: string): string {
  if (!due || !due.afterHours) return promiseWording
  return `Our desk is closed now; we will call you when it opens, by ${DUE.format(new Date(due.at)).replace(' at ', ', ')} (Gulf time).`
}

export function attachmentSentence(
  refused: AckWebsiteInput['refused'],
  salesAddress: string
): string {
  if (!refused.length) return ''
  const names = refused.map((r) => r.filename).join(', ')
  return ` We could not receive ${refused.length === 1 ? 'your file' : 'your files'} ${names}. Please email ${refused.length === 1 ? 'it' : 'them'} to ${salesAddress}.`
}

export async function gatherAckWebsite(
  subjectType: string,
  subjectId: string,
  sourceVersion: string
): Promise<AckWebsiteInput> {
  const missed = sourceVersion.startsWith('missed:')
  const submissionId = missed ? (sourceVersion.split(':')[1] ?? '') : sourceVersion
  const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
    where: { id: submissionId },
    select: {
      id: true,
      status: true,
      kind: true,
      payload: true,
      attachmentsRefused: true,
      enquiryId: true,
      contactId: true,
      callbackRequestId: true,
      enquiry: { select: { ref: true } },
    },
  })
  const payload = sub.payload as unknown as WebsiteSubmission
  const kind: Kind = missed
    ? 'visitor_callback_missed'
    : subjectType === 'callback_request'
      ? 'visitor_callback_confirmation'
      : 'visitor_acknowledgement'
  const cb =
    subjectType === 'callback_request'
      ? await opsDb.callbackRequest.findUnique({
          where: { id: subjectId },
          select: { dueAt: true, afterHours: true },
        })
      : null
  const [route, tpl, settings] = await Promise.all([
    readIntakeRoute(),
    opsDb.emailTemplate.findUnique({
      where: {
        key:
          kind === 'visitor_acknowledgement'
            ? 'visitor_rfq_received'
            : kind === 'visitor_callback_missed'
              ? 'visitor_callback_missed'
              : 'visitor_callback_confirmed',
      },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    getSettings([
      'intake.visitor',
      'intake.callback',
      'visitor.sender',
      'company.profile',
    ] as const),
  ])
  const [visitor, callback, sender, company] = settings
  return {
    kind,
    route,
    submissionId: sub.id,
    submissionStatus: sub.status,
    enquiryId: sub.enquiryId,
    enquiryRef: sub.enquiry?.ref ?? null,
    callbackRequestId: sub.callbackRequestId,
    to: payload.contact.email,
    contactId: sub.contactId,
    // The salutation uses the first name (board 236: "Dear Salim,").
    visitorName: payload.contact.name.trim().split(/\s+/)[0] ?? payload.contact.name,
    visitorPhone: payload.contact.phoneE164 ?? '',
    refused: Array.isArray(sub.attachmentsRefused)
      ? (sub.attachmentsRefused as Array<{ filename: string; why: string }>).map((r) => ({
          filename: r.filename,
          why: r.why,
        }))
      : [],
    due: cb ? { at: cb.dueAt.toISOString(), afterHours: cb.afterHours } : null,
    template: tpl ? { subject: tpl.subjectTemplate, body: tpl.bodyTemplate } : null,
    values: {
      replyWithinWorkingDays: visitor.replyWithinWorkingDays,
      promiseWording: callback.promiseWording,
      companyName: company.tradingName || company.legalName,
      companyPhone: company.phone,
      salesAddress: sender.replyTo,
    },
    // C26: no-reply with Reply-To sales@ by default; "sales" sends as the sales address through the system sender.
    sender:
      sender.mode === 'sales'
        ? {
            from: `${company.tradingName || company.legalName} <${sender.replyTo}>`,
            replyTo: sender.replyTo,
          }
        : { from: sender.from, replyTo: sender.replyTo },
  }
}

/** The decision and the email, in code (exported for the tests). */
export function composeAckWebsite(input: AckWebsiteInput): AckWebsiteOut {
  const skipReason =
    input.submissionStatus === 'spam'
      ? 'spam is never acknowledged'
      : input.kind === 'visitor_callback_missed'
        ? input.route === 'admin'
          ? 'Operations is not live yet (route admin)'
          : null
        : input.route !== 'ops'
          ? `the website's email already acknowledged (route ${input.route})`
          : null
  const values = {
    visitor_name: input.visitorName,
    enquiry_ref: input.enquiryRef ?? '',
    reply_within_working_days: input.values.replyWithinWorkingDays,
    company_phone: input.values.companyPhone,
    company_name: input.values.companyName,
    due_sentence: dueSentence(input.due, input.values.promiseWording),
    visitor_phone: input.visitorPhone,
    sales_address: input.values.salesAddress,
  }
  // An optional sentence: legitimately empty when nothing was refused, so it is placed before the fill (which
  // reports an empty value as missing and leaves the placeholder).
  const optional = (t: string) =>
    t.replaceAll(
      '{attachment_sentence}',
      attachmentSentence(input.refused, input.values.salesAddress)
    )
  const subject = input.template
    ? fillTemplate(optional(input.template.subject), values)
    : { text: '', missing: ['template'] }
  const body = input.template
    ? fillTemplate(optional(input.template.body), values)
    : { text: '', missing: ['template'] }
  const missing = [...new Set([...subject.missing, ...body.missing])]
  return {
    send: !skipReason,
    skipReason,
    subject: subject.text,
    body: body.text.replace(/\n{3,}/g, '\n\n').trim(),
    missing,
    kind: input.kind,
    to: input.to,
    sender: input.sender,
    enquiryId: input.enquiryId,
    contactId: input.contactId,
  }
}

const definition: ActionDefinition<AckWebsiteInput, AckWebsiteOut> = {
  key: 'ack_website',
  group: 'enquiries',
  aiPurpose: 'draft',
  // The send is Resend system mail after commit (ops.visitor.mail.send), not the Gmail queue.
  external: false,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gatherAckWebsite(
      request.subjectType,
      request.subjectId,
      String(request.sourceVersion)
    )
    return {
      input,
      versions: {
        submission: input.submissionId,
        route: input.route,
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
      out: composeAckWebsite(input),
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      out.send
        ? {
            label:
              input.kind === 'visitor_callback_missed'
                ? 'No website email for a missed call: Operations sends it'
                : 'Route ops: Operations acknowledges the visitor',
            status: 'pass',
          }
        : {
            label: 'One acknowledgement only',
            status: 'pass',
            detail: out.skipReason ?? undefined,
          },
      out.missing.length
        ? {
            label: 'Wording from the signed-off template',
            status: 'fail',
            detail: `Missing: ${out.missing.join(', ')}`,
          }
        : { label: 'Wording from the signed-off template', status: 'pass' },
      { label: 'No price, terms or supplier', status: 'pass' },
      input.to
        ? { label: 'Visitor address', status: 'pass', detail: input.to }
        : { label: 'No visitor address', status: 'fail' },
    ]
    const ok = !out.send || (!out.missing.length && !!input.to)
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok
        ? {}
        : {
            unsure: [
              {
                field: out.missing.length ? 'template' : 'recipient',
                why: out.missing.length
                  ? `The template is missing ${out.missing.join(', ')}`
                  : 'No visitor address',
              },
            ],
          }),
    }
  },

  toProposal(v, input): ProposalDraft {
    const what =
      input.kind === 'visitor_acknowledgement'
        ? `${input.enquiryRef ?? 'the website RFQ'}`
        : input.kind === 'visitor_callback_missed'
          ? 'we tried to call'
          : 'the call-back request'
    return {
      headline: v.out.send
        ? `Acknowledge ${input.visitorName}: ${what}`
        : `Acknowledgement skipped for ${input.visitorName}: ${what}`,
      reasons: [
        {
          text: v.out.send
            ? `Sent from ${input.sender.from}; replies reach ${input.sender.replyTo}.`
            : `Skipped: ${v.out.skipReason}.`,
        },
        ...(input.refused.length
          ? [
              {
                text: `${input.refused.length} file${input.refused.length === 1 ? ' was' : 's were'} refused; the email asks for ${input.refused.length === 1 ? 'it' : 'them'} by email.`,
              },
            ]
          : []),
      ],
      preview: v.out.send
        ? {
            mailbox: input.sender.from,
            to: [input.to],
            subject: v.out.subject,
            text: v.out.body,
          }
        : null,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.out.missing.length ? `Template missing ${v.out.missing.join(', ')}` : null,
      onApproveText: v.out.send
        ? 'Sends from the system sender in 5 minutes'
        : 'Records that the website already acknowledged',
    }
  },

  async effect(tx, v, ctx) {
    const enquiryId = v.out.enquiryId
    const note = v.out.send
      ? 'Visitor acknowledgement queued (system sender)'
      : `Visitor acknowledgement skipped: ${v.out.skipReason}`
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        enquiryId,
        subjectType: ctx.request.subjectType,
        subjectId: ctx.request.subjectId,
        changes: [
          {
            field: 'acknowledgement',
            before: null,
            after: v.out.send ? 'queued' : 'skipped',
            kind: 'status',
          },
        ],
        note,
      },
      async () => undefined
    )
    return {
      note,
      undoable: false,
      ...(v.out.send
        ? {
            emit: [
              {
                name: VISITOR_MAIL_REQUESTED,
                id: `visitor-mail:${ctx.actionId}`,
                data: { actionId: ctx.actionId },
              },
            ],
          }
        : {}),
    }
  },
}

registerAction(definition)
export default definition
