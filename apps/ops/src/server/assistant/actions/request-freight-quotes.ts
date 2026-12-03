import 'server-only'
import {
  addWorkingDays,
  cargoText,
  fillTemplate,
  forwarderDenyList,
  scanMoney,
  scanText,
  type CalendarDate,
  type CargoFacts,
  type ScanHit,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { clientDenyList } from '../../identity/supplier-bound'
import { holidaysFor } from '../../mail-send/slot'
import { freightView } from '../../orders/freight'
import { getSettings } from '../../settings/get'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Freight quote requests (`request_freight_quotes`, S25-T03, board 43; Draft and ask). One request per forwarder,
 * from purchase@, in a NEW thread each (never a reply): the cargo facts (pickups with ready dates, cases, weight,
 * volume; a missing figure says so), the delivery point, terms and date, template `forwarder_request`. The
 * identifier check runs in forwarder_request mode: no client name, PO, quotation number, enquiry ref, and no price.
 * Request: subject the order; sourceVersion `request:<freight_request id>`.
 */
export interface FreightRequestInput {
  requestId: string
  orderId: string
  orderRef: string
  status: string
  forwarderName: string
  contact: { id: string | null; firstName: string | null; email: string | null }
  mailbox: { id: string; address: string } | null
  template: { subject: string; body: string } | null
  cargo: CargoFacts
  destination: string | null
  incoterm: string | null
  clientDate: string | null
  readyDate: string | null
  deny: Array<{ term: string; kind: string }>
  replyBy: string
  enquiryId: string
  ownerName: string | null
}
export interface FreightRequestOut {
  requestId: string
  subject: string
  body: string
  missing: string[]
  hits: ScanHit[]
  replyBy: string
}

const cal = (d: Date): CalendarDate => ({
  year: d.getUTCFullYear(),
  month: d.getUTCMonth() + 1,
  day: d.getUTCDate(),
})
const iso = (c: CalendarDate) =>
  `${c.year}-${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`

async function gather(orderId: string, version: string): Promise<FreightRequestInput> {
  const requestId = version.replace(/^request:/, '')
  const r = await opsDb.freightRequest.findUniqueOrThrow({ where: { id: requestId } })
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      id: true,
      ref: true,
      clientPoNumber: true,
      enquiryId: true,
      enquiry: { select: { ref: true } },
      quotation: { select: { number: true } },
      lines: { select: { clientPartNo: true } },
    },
  })
  const [fwd, contact, mailbox, tpl, helper, view, clients, [freight, weekends], holidays] =
    await Promise.all([
      opsDb.company.findUniqueOrThrow({ where: { id: r.forwarderId }, select: { name: true } }),
      r.contactId
        ? opsDb.contact.findUnique({
            where: { id: r.contactId },
            select: { id: true, name: true, email: true },
          })
        : null,
      opsDb.mailbox.findFirst({
        where: { role: 'supplier', status: { in: ['live', 'behind'] } },
        select: { id: true, address: true },
      }),
      opsDb.emailTemplate.findUnique({
        where: { key: 'forwarder_request' },
        select: { subjectTemplate: true, bodyTemplate: true },
      }),
      opsDb.user.findFirst({
        where: { status: 'active', role: 'helper' },
        orderBy: { createdAt: 'asc' },
        select: { name: true },
      }),
      freightView(o.ref),
      clientDenyList(),
      getSettings(['freight', 'calendar.country_weekends'] as const),
      holidaysFor(['AE'], new Date()),
    ])
  const due = addWorkingDays(
    cal(new Date()),
    freight.requestReplyWorkingDays,
    'AE',
    holidays,
    weekends
  )
  const ready =
    view?.cargo.pickups
      .map((p) => p.readyDate)
      .filter((d): d is string => !!d)
      .sort()
      .at(-1) ?? null
  return {
    requestId,
    orderId: o.id,
    orderRef: o.ref,
    status: r.status,
    forwarderName: fwd.name,
    contact: {
      id: contact?.id ?? null,
      firstName: contact?.name?.split(/\s+/)[0] ?? null,
      email: contact?.email ?? null,
    },
    mailbox,
    template: tpl ? { subject: tpl.subjectTemplate, body: tpl.bodyTemplate } : null,
    cargo: view?.cargo ?? {
      pickups: [],
      totals: { cases: null, grossKg: null, volumeM3: null, valueUsd: null },
      missing: [],
      dangerousGoods: null,
    },
    destination: view?.deliveryPoint ?? null,
    incoterm: view?.incoterm ?? null,
    clientDate: view?.clientDate ?? null,
    readyDate: ready,
    deny: forwarderDenyList('forwarder_request', {
      clientTerms: clients,
      orderRefs: [
        o.clientPoNumber,
        o.enquiry.ref,
        o.quotation?.number ?? '',
        ...o.lines.map((l) => l.clientPartNo ?? ''),
      ],
    }),
    replyBy: iso(due),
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

const definition: ActionDefinition<FreightRequestInput, FreightRequestOut> = {
  key: 'request_freight_quotes',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',
  batchable: true,

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    return { input, versions: { status: input.status } }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const origin =
      [...new Set(input.cargo.pickups.map((p) => p.origin.country).filter(Boolean))].join(', ') ||
      'origin to be confirmed'
    const destination = input.destination ?? 'destination to be confirmed'
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      route: `${origin} → ${destination}`,
      mode: 'sea and air',
      cargo: `${cargoText(input.cargo)}${input.clientDate ? `\n\nRequired at destination by ${input.clientDate}.` : ''}\n\nPlease quote insurance separately.`,
      origin,
      destination,
      incoterm: input.incoterm ? `delivery ${input.incoterm}` : 'door delivery',
      ready_date: input.readyDate ?? 'to be confirmed',
      owner_name: input.ownerName ?? 'Purchasing',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: `Freight quotation · ${values.route}`, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const all = `${subject.text}\n${text}`
    return {
      ok: true,
      out: {
        requestId: input.requestId,
        subject: `${subject.text} · ${input.orderRef}`,
        body: text,
        missing: [...new Set([...subject.missing, ...body.missing])],
        hits: [...scanText(all, input.deny), ...scanMoney(all).filter((h) => h.kind === 'amount')],
        replyBy: input.replyBy,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      out.hits.length
        ? {
            label: 'No client name, reference or price',
            status: 'fail',
            detail: out.hits.map((h) => h.term).join(', '),
          }
        : { label: 'No client name, reference or price', status: 'pass' },
      input.mailbox && input.contact.email
        ? { label: 'A new thread from purchase@', status: 'pass', detail: input.mailbox.address }
        : {
            label: 'A new thread from purchase@',
            status: 'fail',
            detail: 'No forwarder contact or purchase mailbox',
          },
      input.cargo.missing.length
        ? { label: 'Cargo facts complete', status: 'warn', detail: input.cargo.missing.join('; ') }
        : { label: 'Cargo facts complete', status: 'pass' },
    ]
    const ok = !out.hits.length && !!input.mailbox && !!input.contact.email && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? (input.cargo.missing.length ? 'likely' : 'sure') : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The request cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Ask ${input.forwarderName} to quote freight for ${input.orderRef}`,
      reasons: [
        {
          text: `Reply by ${v.out.replyBy}.${input.cargo.missing.length ? ` ${input.cargo.missing.length} cargo figures still to confirm.` : ''}`,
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
      onApproveText: `Sends from ${input.mailbox?.address ?? 'purchase@'} in a new thread.`,
    }
  },

  async effect(tx, verified, ctx) {
    const o = verified.out
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'order',
        subjectId: ctx.request.subjectId,
        changes: [{ field: 'freight_request', before: 'draft', after: 'sent', kind: 'other' }],
        note: `Freight quote requested, reply by ${o.replyBy}`,
      },
      (t) =>
        t.freightRequest.update({
          where: { id: o.requestId },
          data: { status: 'sent', replyBy: new Date(`${o.replyBy}T00:00:00Z`) },
        })
    )
    return { note: 'Freight request scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.mailbox || !input.contact.email || v.out.missing.length || v.out.hits.length)
      return null
    return {
      kind: 'forwarder_request',
      mailboxId: input.mailbox.id,
      to: [input.contact.email],
      subject: v.out.subject,
      bodyHtml: html(v.out.body),
      bodyText: v.out.body,
      threadId: null,
      enquiryId: input.enquiryId,
      contactId: input.contact.id,
      subjectType: 'order',
      subjectId: input.orderId,
    }
  },
}

registerAction(definition)
export default definition
