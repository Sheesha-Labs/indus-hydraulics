import 'server-only'
import { fillTemplate, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { clientThread } from '../../enquiry/client-thread'
import { enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { splitView } from '../../orders/shipments'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Board 72 · the client's consent to a part shipment (`client_split_consent`, S25-T05; Draft and ask ×3). From sales@
 * in the client's thread, template `client_split_consent`: the client PO, the line numbers of each shipment, B's
 * date and who pays the extra freight are inserted by code. The reverse identifier check keeps every supplier's name,
 * reference and cost out. Request: subject the order; sourceVersion `consent:<ts>`.
 */
export interface ConsentInput {
  orderId: string
  ref: string
  clientPo: string
  linesA: number[]
  linesB: number[]
  dateB: string | null
  charge: { usd: string } | null
  pending: boolean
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
  supplierTerms: string[]
  enquiryId: string
  ownerName: string | null
}
export interface ConsentOut {
  orderId: string
  subject: string
  body: string
  missing: string[]
  hits: ScanHit[]
}

async function gather(orderId: string): Promise<ConsentInput> {
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      id: true,
      ref: true,
      clientPoNumber: true,
      enquiryId: true,
      enquiry: { select: { owner: { select: { name: true } } } },
      supplierPos: { select: { number: true, supplier: { select: { name: true } } } },
    },
  })
  const [v, thread, tpl, deny] = await Promise.all([
    splitView(o.ref),
    clientThread(o.enquiryId),
    opsDb.emailTemplate.findUnique({
      where: { key: 'client_split_consent' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    enquiryDenyList(o.enquiryId),
  ])
  const nos = (label: string) =>
    v?.lines.filter((l) => l.shipment === label).map((l) => l.lineNo) ?? []
  const later = v?.planned.slice(1) ?? []
  const b = v?.scenarios.split?.shipments.find((s) => s.label === 'B') ?? null
  const charged = later.filter((s) => s.policy === 'charge_client')
  return {
    orderId: o.id,
    ref: o.ref,
    clientPo: o.clientPoNumber,
    linesA: nos('A'),
    linesB: later.flatMap((s) => nos(s.label)),
    dateB: b?.delivered ?? null,
    charge: charged.length
      ? { usd: charged.reduce((s, x) => s + Number(x.extraUsd ?? 0), 0).toFixed(0) }
      : null,
    pending: !!v?.planned.some((s) => s.consent === 'pending'),
    thread:
      thread.mailbox && thread.contact?.email
        ? {
            mailboxId: thread.mailbox.id,
            mailbox: thread.mailbox.address,
            threadId: thread.source?.threadId ?? null,
            to: [thread.contact.email],
            subject: thread.source?.subject ?? `Your order ${o.clientPoNumber}`,
            inReplyTo: thread.source?.rfcMessageId ?? null,
            references: thread.source?.referencesRfcIds ?? [],
          }
        : null,
    contact: { id: thread.contact?.id ?? null, firstName: thread.contact?.firstName ?? null },
    template: tpl ? { subject: tpl.subjectTemplate, body: tpl.bodyTemplate } : null,
    deny,
    supplierTerms: o.supplierPos
      .flatMap((p) => [p.supplier.name, p.number ?? ''])
      .filter((t) => t.trim().length > 2),
    enquiryId: o.enquiryId,
    ownerName: o.enquiry.owner?.name ?? null,
  }
}

const list = (ns: number[]) =>
  ns.length === 1 ? `line ${ns[0]}` : `lines ${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`
const html = (text: string) =>
  text
    .split(/\n{2,}/)
    .map(
      (p) =>
        `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
    )
    .join('')

const definition: ActionDefinition<ConsentInput, ConsentOut> = {
  key: 'client_split_consent',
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
      versions: {
        pending: String(input.pending),
        lines: `${input.linesA.join(',')}|${input.linesB.join(',')}`,
      },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: (input.thread?.subject ?? '').replace(/^(\s*re:\s*)+/i, ''),
      client_po: input.clientPo,
      lines_a: input.linesA.length ? list(input.linesA) : '',
      lines_b: input.linesB.length ? list(input.linesB) : '',
      date_b: input.dateB ?? 'the date we confirm',
      extra_freight_sentence: input.charge
        ? `The second shipment adds freight of USD ${input.charge.usd}, which we would invoice with it.`
        : 'The extra freight is on us.',
      owner_name: input.ownerName ?? 'Indus Hydraulics',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: `RE: ${values.original_subject}`, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const all = `${subject.text}\n${text}`
    const lower = all.toLowerCase()
    const scan = scanClientBound(all, input.deny)
    return {
      ok: true,
      out: {
        orderId: input.orderId,
        subject: subject.text,
        body: text,
        missing: [
          ...new Set([
            ...subject.missing,
            ...body.missing,
            ...(input.linesA.length && input.linesB.length ? [] : ['lines']),
          ]),
        ],
        hits: [
          ...scan.identity,
          ...scan.money.filter((m) => m.kind === 'margin'),
          ...input.supplierTerms
            .filter((t) => lower.includes(t.toLowerCase()))
            .map((t) => ({ term: t, kind: 'supplier', index: lower.indexOf(t.toLowerCase()) })),
        ],
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      input.pending
        ? { label: 'The client’s answer is awaited', status: 'pass' }
        : {
            label: 'The client’s answer is awaited',
            status: 'fail',
            detail: 'Consent is not needed or already recorded',
          },
      out.hits.length
        ? {
            label: 'No supplier names, references, costs or margins',
            status: 'fail',
            detail: out.hits.map((h) => h.term).join(', '),
          }
        : { label: 'No supplier names, references, costs or margins', status: 'pass' },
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
    const ok = input.pending && !out.hits.length && !!input.thread && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The request cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Ask the client to accept a part shipment on ${input.clientPo}`,
      reasons: [
        {
          text: `Ship ${list(input.linesA)} now and ${list(input.linesB)} by ${input.dateB ?? 'a later date'}.`,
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
      onApproveText: `Sends from ${input.thread?.mailbox ?? 'sales@'} in the client’s thread in 5 minutes. Shipment A waits for the answer.`,
    }
  },

  async effect(tx, verified, ctx) {
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'order',
        subjectId: verified.out.orderId,
        changes: [{ field: 'split.consent_asked', before: null, after: 'sent', kind: 'other' }],
        note: 'The client was asked to accept the part shipment',
      },
      async () => undefined
    )
    return { note: 'Consent request scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.thread || v.out.missing.length || v.out.hits.length) return null
    return {
      kind: 'client_split_consent',
      mailboxId: input.thread.mailboxId,
      to: input.thread.to,
      subject: v.out.subject,
      bodyHtml: html(v.out.body),
      bodyText: v.out.body,
      threadId: input.thread.threadId,
      ...(input.thread.inReplyTo
        ? {
            inReplyToRfcId: input.thread.inReplyTo,
            referencesRfcIds: [...input.thread.references, input.thread.inReplyTo],
          }
        : {}),
      enquiryId: input.enquiryId,
      contactId: input.contact.id,
      subjectType: 'order',
      subjectId: input.orderId,
    }
  },
}

registerAction(definition)
export default definition
