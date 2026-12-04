import 'server-only'
import { fillTemplate, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { clientThread } from '../../enquiry/client-thread'
import { enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * #27 advance payment reminders (`advance_reminders`, S24-T03, board 40; max Draft and ask: it quotes an amount, so
 * the send gate also needs a person's approvedById). A short reminder from sales@ in the client's thread from the
 * `advance_reminder` template; the PI number and the amount come from the proforma, never from a model. A paid
 * proforma is never chased. Request: subject client_invoice (the proforma); sourceVersion = the step
 * (reminder_1, reminder_2, or now:<ts> for "Send reminder now").
 */
export interface ReminderInput {
  invoiceId: string
  step: string
  status: string
  number: string | null
  currency: string
  outstanding: string
  clientPo: string
  enquiryId: string
  stage: string
  thread: {
    mailboxId: string
    mailbox: string
    threadId: string | null
    to: string[]
    subject: string
    inReplyTo: string | null
    references: string[]
  } | null
  contact: { id: string | null; firstName: string | null }
  template: { subject: string; body: string } | null
  deny: Awaited<ReturnType<typeof enquiryDenyList>>
  ownerName: string | null
}

export interface ReminderOut {
  invoiceId: string
  step: string
  subject: string
  body: string
  missing: string[]
  hits: ScanHit[]
}

async function gather(invoiceId: string, step: string): Promise<ReminderInput> {
  const pi = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      id: true,
      status: true,
      number: true,
      currency: true,
      amountDue: true,
      amountPaid: true,
      order: {
        select: {
          clientPoNumber: true,
          enquiryId: true,
          stage: true,
          enquiry: { select: { owner: { select: { name: true } } } },
        },
      },
    },
  })
  const [thread, tpl, deny] = await Promise.all([
    clientThread(pi.order.enquiryId),
    opsDb.emailTemplate.findUnique({
      where: { key: 'advance_reminder' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    enquiryDenyList(pi.order.enquiryId),
  ])
  const outstanding = Math.max(0, Number(pi.amountDue) - Number(pi.amountPaid))
  return {
    invoiceId: pi.id,
    step,
    status: pi.status,
    number: pi.number,
    currency: pi.currency,
    outstanding: outstanding.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
    clientPo: pi.order.clientPoNumber,
    enquiryId: pi.order.enquiryId,
    stage: pi.order.stage,
    thread:
      thread.mailbox && thread.contact?.email
        ? {
            mailboxId: thread.mailbox.id,
            mailbox: thread.mailbox.address,
            threadId: thread.source?.threadId ?? null,
            to: [thread.contact.email],
            subject: thread.source?.subject ?? `Your order ${pi.order.clientPoNumber}`,
            inReplyTo: thread.source?.rfcMessageId ?? null,
            references: thread.source?.referencesRfcIds ?? [],
          }
        : null,
    contact: { id: thread.contact?.id ?? null, firstName: thread.contact?.firstName ?? null },
    template: tpl ? { subject: tpl.subjectTemplate, body: tpl.bodyTemplate } : null,
    deny,
    ownerName: pi.order.enquiry.owner?.name ?? null,
  }
}

const definition: ActionDefinition<ReminderInput, ReminderOut> = {
  key: 'advance_reminders',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',
  alwaysAsk: {
    guardrail: 'fixed_client_prices',
    reason: 'A reminder quoting an amount always waits for a person',
  },

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    return { input, versions: { status: input.status, stage: input.stage } }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: (input.thread?.subject ?? '').replace(/^(\s*re:\s*)+/i, ''),
      pi_number: input.number ?? 'our proforma',
      client_po: input.clientPo,
      currency: input.currency,
      advance_amount: input.outstanding,
      owner_name: input.ownerName ?? 'Indus Hydraulics',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: `RE: ${values.original_subject}`, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const scan = scanClientBound(`${subject.text}\n${text}`, input.deny)
    return {
      ok: true,
      out: {
        invoiceId: input.invoiceId,
        step: input.step,
        subject: subject.text,
        body: text,
        missing: [...new Set([...subject.missing, ...body.missing])],
        hits: [...scan.identity, ...scan.money.filter((m) => m.kind === 'margin')],
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const unpaid = !['paid', 'void', 'written_off'].includes(input.status)
    const checks: Check[] = [
      unpaid
        ? { label: 'The advance is still due', status: 'pass' }
        : { label: 'The advance is still due', status: 'fail', detail: 'It is paid' },
      out.hits.length
        ? {
            label: 'No supplier names, costs or margins',
            status: 'fail',
            detail: out.hits.map((h) => h.term).join(', '),
          }
        : { label: 'No supplier names, costs or margins', status: 'pass' },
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
    ]
    const ok = unpaid && !out.hits.length && !!input.thread && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'reminder', why: 'The reminder cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Remind the client about the advance on ${input.clientPo}: ${input.currency} ${input.outstanding}`,
      reasons: [
        { text: `${input.number ?? 'The proforma'} is unpaid (${input.step.replace('_', ' ')}).` },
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
      onApproveText: `Sends from ${input.thread?.mailbox ?? 'sales@'} in the client’s thread in 5 minutes.`,
    }
  },

  async effect(tx, verified, ctx) {
    const o = verified.out
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'client_invoice',
        subjectId: o.invoiceId,
        changes: [
          { field: `advance.${o.step}`, before: 'proposed', after: 'sent', kind: 'decision' },
        ],
        note: `Advance reminder (${o.step.replace('_', ' ')})`,
      },
      (t) =>
        t.reminderStep.updateMany({
          where: { sequence: 'advance', subjectId: o.invoiceId, step: o.step },
          data: { status: 'sent', actionId: ctx.actionId },
        })
    )
    return { note: 'Advance reminder scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.thread || v.out.missing.length || v.out.hits.length) return null
    return {
      kind: 'advance_reminder',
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
      subjectType: 'client_invoice',
      subjectId: input.invoiceId,
    }
  },
}

registerAction(definition)
export default definition
