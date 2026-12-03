import 'server-only'
import {
  cargoText,
  fillTemplate,
  forwarderDenyList,
  replyReferences,
  scanMoney,
  scanText,
  type ScanHit,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { clientDenyList } from '../../identity/supplier-bound'
import { freightView, markFreightBooked } from '../../orders/freight'
import { getSettings } from '../../settings/get'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Freight booking (`book_freight`, S25-T04, board 43; Draft and ask). From purchase@ in the forwarder's quote thread
 * (the request's), template `forwarder_booking`: the forwarder's quote reference, the pickups and cargo, the
 * consignee and delivery address. The identifier check runs in forwarder_booking mode: the consignee may be named
 * (`freight.bookingMayNameConsignee`); the client PO, quotation number, enquiry ref and any price may not. The
 * booking guards (inspection pause, expiry, the 12% floor) ran in bookFreight before the request; they run again
 * here so a stale card cannot book. Request: subject the order; sourceVersion `book:<freight_quote id>:<ts>`.
 */
export interface BookInput {
  quoteId: string
  orderId: string
  orderRef: string
  forwarderName: string
  forwarderRef: string | null
  bookedAt: string | null
  paused: string | null
  expired: boolean
  contact: { id: string | null; firstName: string | null; email: string | null }
  mailbox: { id: string; address: string } | null
  thread: { threadId: string | null; subject: string; inReplyTo: string | null } | null
  template: { subject: string; body: string } | null
  origin: string
  readyDate: string | null
  consignee: string
  cargo: string
  deny: Array<{ term: string; kind: string }>
  enquiryId: string
  ownerName: string | null
}
export interface BookOut {
  quoteId: string
  subject: string
  body: string
  missing: string[]
  hits: ScanHit[]
}

async function gather(orderId: string, version: string): Promise<BookInput> {
  const quoteId = version.split(':')[1] ?? ''
  const q = await opsDb.freightQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: {
      id: true,
      forwarderId: true,
      forwarderRef: true,
      bookedAt: true,
      requestId: true,
      forwarder: { select: { name: true, aliases: true } },
    },
  })
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      id: true,
      ref: true,
      clientPoNumber: true,
      deliveryPoint: true,
      enquiryId: true,
      enquiry: { select: { ref: true } },
      quotation: { select: { number: true } },
      client: { select: { name: true, aliases: true } },
      lines: { select: { clientPartNo: true } },
    },
  })
  const req = q.requestId
    ? await opsDb.freightRequest.findUnique({
        where: { id: q.requestId },
        select: { contactId: true, outboundId: true },
      })
    : null
  const [contact, mailbox, tpl, helper, view, clients, [freight], sent] = await Promise.all([
    req?.contactId
      ? opsDb.contact.findUnique({
          where: { id: req.contactId },
          select: { id: true, name: true, email: true },
        })
      : opsDb.contact.findFirst({
          where: { companyId: q.forwarderId, email: { not: null }, archivedAt: null },
          orderBy: { createdAt: 'asc' },
          select: { id: true, name: true, email: true },
        }),
    opsDb.mailbox.findFirst({
      where: { role: 'supplier', status: { in: ['live', 'behind'] } },
      select: { id: true, address: true },
    }),
    opsDb.emailTemplate.findUnique({
      where: { key: 'forwarder_booking' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    opsDb.user.findFirst({
      where: { status: 'active', role: 'helper' },
      orderBy: { createdAt: 'asc' },
      select: { name: true },
    }),
    freightView(o.ref),
    clientDenyList(),
    getSettings(['freight'] as const),
    req?.outboundId
      ? opsDb.outboundEmail.findUnique({
          where: { id: req.outboundId },
          select: { threadId: true, subject: true, rfcMessageId: true },
        })
      : null,
  ])
  const row = view?.quotes.find((x) => x.id === q.id)
  const origin = [
    ...new Set(
      view?.cargo.pickups
        .map((p) => [p.origin.city, p.origin.country].filter(Boolean).join(', '))
        .filter(Boolean) ?? []
    ),
  ].join('; ')
  return {
    quoteId: q.id,
    orderId: o.id,
    orderRef: o.ref,
    forwarderName: q.forwarder.name,
    forwarderRef: q.forwarderRef,
    bookedAt: q.bookedAt?.toISOString() ?? null,
    paused: view?.pausedReason ?? null,
    expired: row?.expired ?? false,
    contact: {
      id: contact?.id ?? null,
      firstName: contact?.name?.split(/\s+/)[0] ?? null,
      email: contact?.email ?? null,
    },
    mailbox,
    thread: sent
      ? { threadId: sent.threadId, subject: sent.subject, inReplyTo: sent.rfcMessageId }
      : null,
    template: tpl ? { subject: tpl.subjectTemplate, body: tpl.bodyTemplate } : null,
    origin: origin || 'the supplier’s works',
    readyDate:
      view?.cargo.pickups
        .map((p) => p.readyDate)
        .filter((d): d is string => !!d)
        .sort()
        .at(-1) ?? null,
    consignee:
      [freight.bookingMayNameConsignee ? o.client.name : null, o.deliveryPoint]
        .filter(Boolean)
        .join('\n') || 'Delivery address to follow',
    cargo: view ? cargoText(view.cargo) : '',
    deny: forwarderDenyList('forwarder_booking', {
      clientTerms: clients,
      orderRefs: [
        o.clientPoNumber,
        o.enquiry.ref,
        o.quotation?.number ?? '',
        ...o.lines.map((l) => l.clientPartNo ?? ''),
      ],
      consignee: { name: o.client.name, aliases: o.client.aliases },
      mayNameConsignee: freight.bookingMayNameConsignee,
    }),
    enquiryId: o.enquiryId,
    ownerName: helper?.name ?? 'Purchasing',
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

const definition: ActionDefinition<BookInput, BookOut> = {
  key: 'book_freight',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    return { input, versions: { booked: input.bookedAt ?? '', paused: input.paused ?? '' } }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: input.thread?.subject ?? `Freight booking · ${input.orderRef}`,
      forwarder_ref: input.forwarderRef ?? 'as quoted',
      origin: input.origin,
      ready_date: input.readyDate ?? 'the date we confirm',
      consignee: `${input.consignee}\n\n${input.cargo}`.trim(),
      owner_name: input.ownerName ?? 'Purchasing',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: values.original_subject, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const all = `${subject.text}\n${text}`
    return {
      ok: true,
      out: {
        quoteId: input.quoteId,
        subject: input.thread ? `Re: ${subject.text.replace(/^(\s*re:\s*)+/i, '')}` : subject.text,
        body: text,
        missing: [...new Set([...subject.missing, ...body.missing])],
        hits: [...scanText(all, input.deny), ...scanMoney(all).filter((h) => h.kind === 'amount')],
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const guard = input.bookedAt
      ? 'Already booked'
      : input.paused
        ? `Paused: ${input.paused}`
        : input.expired
          ? 'The quote has expired'
          : null
    const checks: Check[] = [
      guard
        ? { label: 'Freight may be booked', status: 'fail', detail: guard }
        : { label: 'Freight may be booked', status: 'pass' },
      out.hits.length
        ? {
            label: 'No client PO, reference or price',
            status: 'fail',
            detail: out.hits.map((h) => h.term).join(', '),
          }
        : { label: 'No client PO, reference or price', status: 'pass' },
      input.mailbox && input.contact.email
        ? {
            label: 'From purchase@ in the forwarder’s thread',
            status: 'pass',
            detail: input.mailbox.address,
          }
        : {
            label: 'From purchase@ in the forwarder’s thread',
            status: 'fail',
            detail: 'No forwarder contact or purchase mailbox',
          },
    ]
    const ok =
      !guard && !out.hits.length && !!input.mailbox && !!input.contact.email && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The booking cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Book freight with ${input.forwarderName} for ${input.orderRef}`,
      reasons: [
        {
          text: `Quote ${input.forwarderRef ?? 'as received'}; collection ${input.readyDate ?? 'to be confirmed'}.`,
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
      onApproveText: `Sends from ${input.mailbox?.address ?? 'purchase@'} in the forwarder’s thread; the shipment is booked.`,
    }
  },

  async effect(tx, verified, ctx) {
    await markFreightBooked(tx, verified.out.quoteId, ctx.actionId)
    return { note: 'Freight booking scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.mailbox || !input.contact.email || v.out.missing.length || v.out.hits.length)
      return null
    return {
      kind: 'forwarder_booking',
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
