import 'server-only'
import {
  forwarderDenyList,
  replyReferences,
  scanMoney,
  scanText,
  type ScanHit,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { checkSupplierBound, clientDenyList } from '../../identity/supplier-bound'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Board 44 · a missing shipping document (`request_shipping_document`, S26-T01; Draft and ask ×3). A supplier
 * document is asked for from purchase@ in the supplier PO's thread (the identifier check keeps the client out); a
 * freight document from purchase@ in the forwarder's booking thread (forwarder_booking mode: no client PO, quotation
 * or price). Code writes the wording; no model. Request: subject the order; sourceVersion `doc:<requirement>:<ts>`.
 */
const WORD: Record<string, string> = {
  supplier_invoice: 'commercial invoice',
  supplier_packing_list: 'packing list',
  mill_test_certificate: 'mill test certificate (EN 10204 3.1)',
  certificate_of_origin: 'certificate of origin',
  test_report: 'test report',
  certificate_of_conformity: 'certificate of conformity',
  air_waybill: 'air waybill',
  bill_of_lading: 'bill of lading',
  insurance_certificate: 'insurance certificate',
  customs_declaration: 'customs declaration',
  exit_certificate: 'exit certificate (proof of export)',
}

export interface DocRequestInput {
  requirementId: string
  orderId: string
  kind: string
  issuer: string
  status: string
  partyName: string
  reference: string | null
  contact: { id: string | null; firstName: string | null; email: string | null }
  mailbox: { id: string; address: string } | null
  thread: { threadId: string | null; subject: string; inReplyTo: string | null } | null
  deny: Array<{ term: string; kind: string }> | null
  enquiryId: string
  ownerName: string | null
}
export interface DocRequestOut {
  requirementId: string
  subject: string
  body: string
  hits: ScanHit[]
}

async function gather(orderId: string, version: string): Promise<DocRequestInput> {
  const requirementId = version.split(':')[1] ?? ''
  const r = await opsDb.shippingDocRequirement.findUniqueOrThrow({
    where: { id: requirementId },
    select: {
      id: true,
      documentKind: true,
      issuer: true,
      status: true,
      supplierPoId: true,
      shipment: {
        select: {
          freightQuote: { select: { forwarderRef: true, forwarderId: true, requestId: true } },
        },
      },
    },
  })
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      enquiryId: true,
      clientPoNumber: true,
      enquiry: { select: { ref: true } },
      quotation: { select: { number: true } },
      client: { select: { name: true, aliases: true } },
    },
  })
  const [mailbox, helper] = await Promise.all([
    opsDb.mailbox.findFirst({
      where: { role: 'supplier', status: { in: ['live', 'behind'] } },
      select: { id: true, address: true },
    }),
    opsDb.user.findFirst({
      where: { status: 'active', role: 'helper' },
      orderBy: { createdAt: 'asc' },
      select: { name: true },
    }),
  ])
  const base = {
    requirementId: r.id,
    orderId,
    kind: r.documentKind,
    issuer: r.issuer,
    status: r.status,
    mailbox,
    enquiryId: o.enquiryId,
    ownerName: helper?.name ?? 'Purchasing',
  }
  if (r.issuer === 'supplier' && r.supplierPoId) {
    const po = await opsDb.supplierPo.findUniqueOrThrow({
      where: { id: r.supplierPoId },
      select: {
        number: true,
        sentOutboundId: true,
        supplier: { select: { name: true } },
        contact: { select: { id: true, name: true, email: true } },
      },
    })
    const sent = po.sentOutboundId
      ? await opsDb.outboundEmail.findUnique({
          where: { id: po.sentOutboundId },
          select: { threadId: true, subject: true, rfcMessageId: true },
        })
      : null
    return {
      ...base,
      partyName: po.supplier.name,
      reference: po.number,
      contact: {
        id: po.contact?.id ?? null,
        firstName: po.contact?.name?.split(/\s+/)[0] ?? null,
        email: po.contact?.email ?? null,
      },
      thread: {
        threadId: sent?.threadId ?? null,
        subject: sent?.subject ?? `Purchase order ${po.number ?? ''}`.trim(),
        inReplyTo: sent?.rfcMessageId ?? null,
      },
      deny: null,
    }
  }
  const q = r.shipment?.freightQuote
  const fwd = q
    ? await opsDb.company.findUnique({ where: { id: q.forwarderId }, select: { name: true } })
    : null
  const req = q?.requestId
    ? await opsDb.freightRequest.findUnique({
        where: { id: q.requestId },
        select: { contactId: true, outboundId: true },
      })
    : null
  const [contact, sent, clients] = await Promise.all([
    req?.contactId
      ? opsDb.contact.findUnique({
          where: { id: req.contactId },
          select: { id: true, name: true, email: true },
        })
      : null,
    req?.outboundId
      ? opsDb.outboundEmail.findUnique({
          where: { id: req.outboundId },
          select: { threadId: true, subject: true, rfcMessageId: true },
        })
      : null,
    clientDenyList(),
  ])
  return {
    ...base,
    partyName: fwd?.name ?? 'the forwarder',
    reference: q?.forwarderRef ?? null,
    contact: {
      id: contact?.id ?? null,
      firstName: contact?.name?.split(/\s+/)[0] ?? null,
      email: contact?.email ?? null,
    },
    thread: sent
      ? { threadId: sent.threadId, subject: sent.subject, inReplyTo: sent.rfcMessageId }
      : null,
    deny: forwarderDenyList('forwarder_booking', {
      clientTerms: clients,
      orderRefs: [o.clientPoNumber, o.enquiry.ref, o.quotation?.number ?? ''],
      consignee: { name: o.client.name, aliases: o.client.aliases },
    }),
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

const definition: ActionDefinition<DocRequestInput, DocRequestOut> = {
  key: 'request_shipping_document',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    return { input, versions: { status: input.status } }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const what = WORD[input.kind] ?? input.kind.replace(/_/g, ' ')
    const subject = `Re: ${(input.thread?.subject ?? 'Documents').replace(/^(\s*re:\s*)+/i, '')}`
    const body = [
      `Dear ${input.contact.firstName ?? 'Sir or Madam'},`,
      `Could you please send the ${what}${input.reference ? ` for ${input.reference}` : ''}? We need it before the goods are shipped.`,
      `Kind regards,\n${input.ownerName ?? 'Purchasing'}`,
    ].join('\n\n')
    const all = `${subject}\n${body}`
    const hits =
      input.issuer === 'supplier'
        ? (await checkSupplierBound(all, { exempt: [input.partyName.toLowerCase()] })).hits
        : [...scanText(all, input.deny ?? []), ...scanMoney(all).filter((h) => h.kind === 'amount')]
    return {
      ok: true,
      out: { requirementId: input.requirementId, subject, body, hits },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const missing = ['awaited', 'requested'].includes(input.status)
    const checks: Check[] = [
      missing
        ? { label: 'The document is still missing', status: 'pass' }
        : { label: 'The document is still missing', status: 'fail', detail: 'It has arrived' },
      out.hits.length
        ? {
            label: 'Nothing that identifies the client or a price',
            status: 'fail',
            detail: out.hits.map((h) => h.term).join(', '),
          }
        : { label: 'Nothing that identifies the client or a price', status: 'pass' },
      input.mailbox && input.contact.email
        ? { label: 'From purchase@ in their thread', status: 'pass', detail: input.mailbox.address }
        : {
            label: 'From purchase@ in their thread',
            status: 'fail',
            detail: 'No contact or purchase mailbox',
          },
    ]
    const ok = missing && !out.hits.length && !!input.mailbox && !!input.contact.email
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The request cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Ask ${input.partyName.split(/\s+/)[0]} for the ${WORD[input.kind] ?? input.kind.replace(/_/g, ' ')}`,
      reasons: [{ text: 'It is on the order’s document checklist and has not arrived.' }],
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
      onApproveText: `Sends from ${input.mailbox?.address ?? 'purchase@'} in their thread.`,
    }
  },

  async effect(tx, verified, ctx) {
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'order',
        subjectId: ctx.request.subjectId,
        changes: [
          { field: 'document_requirement', before: 'awaited', after: 'requested', kind: 'other' },
        ],
        note: 'Missing document requested',
      },
      (t) =>
        t.shippingDocRequirement.update({
          where: { id: verified.out.requirementId },
          data: { status: 'requested', requestedAt: new Date() },
        })
    )
    return { note: 'Document request scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.mailbox || !input.contact.email || v.out.hits.length) return null
    return {
      kind: input.issuer === 'supplier' ? 'supplier_query' : 'forwarder_document_request',
      mailboxId: input.mailbox.id,
      to: [input.contact.email],
      subject: v.out.subject,
      bodyHtml: html(v.out.body),
      bodyText: v.out.body,
      threadId: input.thread?.threadId ?? null,
      ...(input.thread?.inReplyTo
        ? {
            inReplyToRfcId: input.thread.inReplyTo,
            referencesRfcIds: replyReferences([], input.thread.inReplyTo),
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
