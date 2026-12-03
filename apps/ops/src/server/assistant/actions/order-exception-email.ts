import 'server-only'
import { replyReferences, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { clientThread } from '../../enquiry/client-thread'
import { enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { checkSupplierBound } from '../../identity/supplier-bound'
import type { ExceptionEmailDraft } from '../../orders/exceptions/service'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Every email drafted on an order exception (`order_exception_email`, S28; Draft and ask in every mode, max Draft and
 * ask). The draft is stored on the exception by the page's decision; this action proposes it, checked in the right
 * direction: to a client from sales@ in the client's thread, nothing that names a supplier, its references, costs or
 * margins; to a supplier from purchase@ in the PO thread, nothing that identifies the client. Request: subject the
 * exception; sourceVersion `<purpose>:<ts>`.
 */
interface Input {
  exceptionId: string
  purpose: string
  status: string
  draft: ExceptionEmailDraft | null
  mailbox: { id: string; address: string } | null
  thread: { threadId: string | null; inReplyTo: string | null; references: string[] } | null
  contactId: string | null
  enquiryId: string
  orderId: string
  hits: ScanHit[]
}
interface Out {
  exceptionId: string
  purpose: string
  hits: ScanHit[]
}

async function gather(exceptionId: string, version: string): Promise<Input> {
  // sourceVersion is `<purpose>:<ts>`; a purpose may itself hold a colon (amend:<po id>, claim:forwarder).
  const purpose = version.includes(':') ? version.slice(0, version.lastIndexOf(':')) : version
  const e = await opsDb.orderException.findUniqueOrThrow({
    where: { id: exceptionId },
    select: { status: true, effects: true, enquiryId: true, orderId: true },
  })
  const draft =
    ((e.effects ?? {}) as { emails?: ExceptionEmailDraft[] }).emails?.find(
      (x) => x.purpose === purpose
    ) ?? null
  const base = {
    exceptionId,
    purpose,
    status: e.status,
    draft,
    enquiryId: e.enquiryId,
    orderId: e.orderId,
  }
  if (!draft) return { ...base, mailbox: null, thread: null, contactId: null, hits: [] }
  const text = `${draft.subject}\n${draft.body}`
  if (draft.mailbox === 'sales') {
    const [t, deny] = await Promise.all([clientThread(e.enquiryId), enquiryDenyList(e.enquiryId)])
    const scan = scanClientBound(text, deny)
    return {
      ...base,
      mailbox: t.mailbox ? { id: t.mailbox.id, address: t.mailbox.address } : null,
      thread: t.source
        ? {
            threadId: t.source.threadId ?? null,
            inReplyTo: t.source.rfcMessageId ?? null,
            references: t.source.referencesRfcIds ?? [],
          }
        : null,
      contactId: t.contact?.id ?? null,
      hits: [...scan.identity, ...scan.money.filter((m) => m.kind === 'margin')],
    }
  }
  const po = draft.supplierPoId
    ? await opsDb.supplierPo.findUnique({
        where: { id: draft.supplierPoId },
        select: {
          sentOutboundId: true,
          supplier: { select: { name: true } },
          contact: { select: { id: true } },
        },
      })
    : null
  const [mailbox, sent, check] = await Promise.all([
    opsDb.mailbox.findFirst({
      where: { role: 'supplier', status: { in: ['live', 'behind'] } },
      select: { id: true, address: true },
    }),
    po?.sentOutboundId
      ? opsDb.outboundEmail.findUnique({
          where: { id: po.sentOutboundId },
          select: { threadId: true, rfcMessageId: true },
        })
      : null,
    checkSupplierBound(text, { exempt: po ? [po.supplier.name.toLowerCase()] : [] }),
  ])
  return {
    ...base,
    mailbox,
    thread: sent ? { threadId: sent.threadId, inReplyTo: sent.rfcMessageId, references: [] } : null,
    contactId: po?.contact?.id ?? null,
    hits: check.hits,
  }
}

const html = (text: string) =>
  text
    .split(/\n{2,}/)
    .map(
      (p) =>
        `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
    )
    .join('')

const definition: ActionDefinition<Input, Out> = {
  key: 'order_exception_email',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',
  alwaysAsk: {
    guardrail: 'fixed_client_prices',
    reason: 'An exception email always waits for a person',
  },

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    return { input, versions: { status: input.status, body: input.draft?.body ?? '' } }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    return {
      ok: true,
      out: { exceptionId: input.exceptionId, purpose: input.purpose, hits: input.hits },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const d = input.draft
    const label =
      d?.mailbox === 'sales' ? 'Checked · no supplier names' : 'Checked · no client identifiers'
    const checks: Check[] = [
      d
        ? { label: 'The draft is on the exception', status: 'pass' }
        : { label: 'The draft is on the exception', status: 'fail', detail: 'Not found' },
      out.hits.length
        ? { label, status: 'fail', detail: out.hits.map((h) => h.term).join(', ') }
        : { label, status: 'pass' },
      input.mailbox && d?.to.length
        ? {
            label: `From ${d.mailbox}@ in its thread`,
            status: 'pass',
            detail: input.mailbox.address,
          }
        : { label: 'A mailbox and a recipient', status: 'fail', detail: 'No mailbox or recipient' },
      ...(d?.statesClientAmount
        ? [{ label: 'States an amount to the client: Krishan approves', status: 'warn' as const }]
        : []),
    ]
    const ok =
      !!d &&
      !out.hits.length &&
      !!input.mailbox &&
      !!d.to.length &&
      !['resolved', 'cancelled'].includes(input.status)
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The email cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    const d = input.draft
    return {
      headline: d ? d.subject : 'Exception email',
      reasons: [{ text: `Drafted for the exception (${input.purpose.replace(/_/g, ' ')}).` }],
      preview:
        d && input.mailbox
          ? { mailbox: input.mailbox.address, to: d.to, subject: d.subject, text: d.body }
          : null,
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: `Sends from ${input.mailbox?.address ?? 'the mailbox'} in its thread after the 5-minute undo.`,
    }
  },

  async effect(tx, verified, ctx) {
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'order_exception',
        subjectId: verified.out.exceptionId,
        changes: [
          { field: `email.${verified.out.purpose}`, before: null, after: 'sent', kind: 'other' },
        ],
      },
      async () => undefined
    )
    return { note: 'Exception email scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    const d = input.draft
    if (!d || !input.mailbox || !d.to.length || v.out.hits.length) return null
    return {
      kind: d.kind,
      mailboxId: input.mailbox.id,
      to: d.to,
      subject: d.subject,
      bodyHtml: html(d.body),
      bodyText: d.body,
      threadId: input.thread?.threadId ?? null,
      ...(input.thread?.inReplyTo
        ? {
            inReplyToRfcId: input.thread.inReplyTo,
            referencesRfcIds: replyReferences(input.thread.references, input.thread.inReplyTo),
          }
        : {}),
      enquiryId: input.enquiryId,
      contactId: input.contactId,
      subjectType: 'order_exception',
      subjectId: input.exceptionId,
    }
  },
}

registerAction(definition)
export default definition
