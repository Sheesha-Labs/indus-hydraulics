import 'server-only'
import { fillTemplate, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { clientThread } from '../../enquiry/client-thread'
import { enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * #31 payment reminders (`payment_reminders`, S27-T03, board 203; Draft and ask in every mode: it quotes an amount, so
 * the send gate also needs a person's approvedById). A short reminder from sales@ in the client's thread from the
 * `payment_reminder` template; the invoice number, amount and due date come from the invoice, the sentence per step
 * from code, never a model. A paid, disputed or written-off invoice is never chased. Request: subject client_invoice
 * (the tax invoice); sourceVersion = the step (minus7, due, plus7, plus14).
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
  dueDate: string | null
  daysOverdue: number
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
      dueAt: true,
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
      where: { key: 'payment_reminder' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    enquiryDenyList(pi.order.enquiryId),
  ])
  const outstanding = pi.amountDue.sub(pi.amountPaid)
  const today = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')
  return {
    invoiceId: pi.id,
    step,
    status: pi.status,
    number: pi.number,
    currency: pi.currency,
    outstanding: (outstanding.isNegative() ? outstanding.mul(0) : outstanding)
      .toNumber()
      .toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    dueDate: pi.dueAt ? pi.dueAt.toISOString().slice(0, 10) : null,
    daysOverdue: pi.dueAt ? Math.max(0, Math.floor((today - pi.dueAt.getTime()) / 86_400_000)) : 0,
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
  key: 'payment_reminders',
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
      reminder_sentence: input.step.startsWith('minus')
        ? 'A friendly reminder that the invoice below falls due next week.'
        : input.step === 'due'
          ? 'The invoice below is due today. Could you let us know when payment is scheduled?'
          : `The invoice below is now ${input.daysOverdue} days overdue. Could you arrange payment, or let us know if anything is holding it?`,
      invoice_number: input.number ?? 'our invoice',
      currency: input.currency,
      amount_due: input.outstanding,
      due_date: input.dueDate ?? 'on receipt',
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
    const unpaid = ['sent', 'part_paid', 'overdue'].includes(input.status)
    const checks: Check[] = [
      unpaid
        ? { label: 'The invoice is still unpaid', status: 'pass' }
        : {
            label: 'The invoice is still unpaid',
            status: 'fail',
            detail: 'Paid, disputed or written off',
          },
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
      headline: `Remind the client about ${input.number ?? 'the invoice'}: ${input.currency} ${input.outstanding}`,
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
          {
            field: `payment_reminder.${o.step}`,
            before: 'proposed',
            after: 'sent',
            kind: 'decision',
          },
        ],
        note: `Payment reminder (${o.step})`,
      },
      (t) =>
        t.reminderStep.updateMany({
          where: { sequence: 'payment', subjectId: o.invoiceId, step: o.step },
          data: { status: 'sent', actionId: ctx.actionId },
        })
    )
    return { note: 'Payment reminder scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.thread || v.out.missing.length || v.out.hits.length) return null
    return {
      kind: 'payment_reminder',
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
