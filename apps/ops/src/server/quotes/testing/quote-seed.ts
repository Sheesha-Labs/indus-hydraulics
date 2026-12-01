import { createHash } from 'node:crypto'
import type { StructuredResult } from '@indus/ops-ai'
import type { RfqLineRef } from '@indus/ops-core'
import type { opsDb as OpsDb } from '@indus/ops-db'
import {
  toApi,
  type CaptureOutput,
  type CapturedLineRaw,
  type CapturedQuoteRaw,
} from '../../assistant/prompts/capture-supplier-quote.v1'
import type { ActionAi } from '../../assistant/types'
import { seedSentRfq, type SentRfqSeed } from '../../sourcing/testing/chasing-seed'
import { loadMessageCapture, rfqLinesFor } from '../load'
import { persistCapture, type PersistResult } from '../persist'
import { runCaptureStep, type CaptureStepOut } from '../run-capture'

/**
 * S15 DB tests, e2e and parity data: one RFQ sent to one supplier (the S14 seed), replies from that supplier in
 * its thread, and a capture run on a reply with a recorded model answer whose quotes are copied from the reply's
 * text (so every span resolves). Invented names and figures only (CLAUDE.md §12).
 */
export interface QuoteRfqSeed extends SentRfqSeed {
  lines: RfqLineRef[]
  contactEmail: string
}

export async function seedQuoteRfq(
  db: typeof OpsDb,
  opts: { tag: string; ref: string; recipients?: number }
): Promise<QuoteRfqSeed> {
  const s = await seedSentRfq(db, {
    tag: opts.tag,
    ref: opts.ref,
    recipients: Array.from({ length: opts.recipients ?? 1 }, (_, i) => ({
      supplier: i,
      replyByDays: 2,
    })),
  })
  const r = await db.supplierRfqRecipient.findUniqueOrThrow({
    where: { id: s.recipientIds[0]! },
    select: { contact: { select: { email: true } } },
  })
  return { ...s, lines: await rfqLinesFor(s.rfqId), contactEmail: r.contact!.email! }
}

let n = 0
/** An inbound reply in the recipient's thread. */
export async function inboundReply(
  db: typeof OpsDb,
  s: QuoteRfqSeed,
  body: string,
  opts: { recipient?: number; subject?: string; at?: Date } = {}
): Promise<string> {
  const i = opts.recipient ?? 0
  const threadId = s.threadIds[i]!
  const contact = await db.supplierRfqRecipient.findUniqueOrThrow({
    where: { id: s.recipientIds[i]! },
    select: { contact: { select: { email: true, name: true } } },
  })
  const at = opts.at ?? new Date()
  n++
  const m = await db.mailMessage.create({
    data: {
      mailboxId: s.purchaseMailboxId,
      threadId,
      gmailMessageId: `s15-${s.rfqRef}-${n}-${at.getTime()}`,
      rfcMessageId: `<s15-${s.rfqRef}-${n}-${at.getTime()}@supplier.example.test>`,
      direction: 'inbound',
      origin: 'live',
      fromAddress: contact.contact!.email!,
      fromName: contact.contact!.name,
      toAddresses: ['purchase@example.test'],
      ccAddresses: [],
      subject: opts.subject ?? `RE: RFQ ${s.rfqRef}`,
      bodyText: body,
      bodyTextHash: createHash('sha256').update(body).digest('hex'),
      sentAt: at,
      receivedAt: at,
      labelsApplied: [],
      classification: 'supplier_quote',
    },
    select: { id: true },
  })
  return m.id
}

const ev = <F extends string>(field: F, quote: string) => ({
  field,
  quote,
  page: null,
  sheet: null,
  cellRef: null,
})

export interface QuoteLineSpec {
  /** Index into the RFQ lines. */
  line: number
  /** The printed price, exactly as it appears in the body. */
  price?: string
  qty?: string
  state?: CapturedLineRaw['lineState']
  make?: string
  partNo?: string
  per?: CapturedLineRaw['per']
  perQty?: string
  lead?: string
  conditions?: string[]
  promised?: string
}

/**
 * A reply body and the model's answer for it: one line per spec, "<internalRef> <partNo> <qty> nos <price>", so
 * every quote is found again in the body.
 */
export function replyFor(
  s: QuoteRfqSeed,
  q: {
    no: string
    currency?: string | null
    date?: string
    validity?: string
    lines: QuoteLineSpec[]
    total?: string
    leadTimesOnly?: boolean
  }
): { body: string; answer: CaptureOutput } {
  const rows: string[] = []
  const lines: CapturedLineRaw[] = []
  for (const [i, spec] of q.lines.entries()) {
    const l = s.lines[spec.line]!
    const part = spec.partNo ?? l.partNo ?? `ITEM-${spec.line + 1}`
    const qty = `${spec.qty ?? l.qty} nos`
    const price = spec.price ?? ''
    const make = spec.make ? ` ${spec.make}` : ''
    const lead = spec.lead ? ` ${spec.lead}` : ''
    const cond = spec.conditions?.length ? ` (${spec.conditions.join('; ')})` : ''
    const state =
      spec.state === 'regret'
        ? ' regret, cannot offer'
        : spec.state === 'to_follow'
          ? ` price to follow by ${spec.promised ?? 'next week'}`
          : ''
    const row = q.leadTimesOnly
      ? `${l.internalRef} ${part} lead time${lead}`
      : `${l.internalRef} ${part}${make} ${qty}${price ? ` ${price}` : ''}${spec.per && spec.per !== 'piece' ? ` per ${spec.per}${spec.perQty ? ` of ${spec.perQty}` : ''}` : ''}${lead}${cond}${state}`
    rows.push(row)
    lines.push({
      position: i + 1,
      supplierItem: l.internalRef,
      printedPartNo: part,
      make: spec.make ?? null,
      description: l.description,
      qtyPrinted: q.leadTimesOnly || spec.state === 'regret' ? null : qty,
      uomPrinted: null,
      unitPricePrinted: price || null,
      per: spec.per ?? 'piece',
      perQty: spec.perQty ?? null,
      lineTotalPrinted: null,
      leadTimePrinted: spec.lead ?? null,
      stockPrinted: null,
      weightPrinted: null,
      volumePrinted: null,
      hsPrinted: null,
      conditions: spec.conditions ?? [],
      mapsTo: l.internalRef ? { kind: 'internal_ref', value: l.internalRef } : null,
      lineState: spec.state ?? 'quoted',
      promisedPrinted: spec.promised ?? null,
      evidence: [
        ev('partNo', `${l.internalRef} ${part}`),
        ...(q.leadTimesOnly || spec.state === 'regret' ? [] : [ev('qty', qty)]),
        ...(price ? [ev('unitPrice', price)] : []),
        ...(spec.lead ? [ev('leadTime', spec.lead.trim())] : []),
      ],
      doubts: [],
    })
  }
  const head = [
    `Dear Sir,`,
    ``,
    q.leadTimesOnly
      ? `Further to our quotation ${q.no}, lead times below.`
      : `Please find our quotation ${q.no}${q.date ? ` dated ${q.date}` : ''}.`,
    ...(q.currency ? [`All prices in ${q.currency}.`] : []),
    ...(q.validity ? [`Validity: ${q.validity}.`] : []),
    ``,
  ]
  const body = [...head, ...rows, ...(q.total ? [``, `Total ${q.total}`] : []), ``, `Regards`].join(
    '\n'
  )
  const quote: CapturedQuoteRaw = {
    supplierQuoteNo: q.no,
    date: q.date ?? null,
    currencyPrinted: q.currency ?? null,
    incoterm: null,
    place: null,
    validityPrinted: q.validity ?? null,
    payment: null,
    origin: null,
    certification: null,
    packing: null,
    freight: null,
    moq: null,
    totalPrinted: q.total ?? null,
    state: 'full',
    evidence: [
      ev('supplierQuoteNo', `quotation ${q.no}`),
      ...(q.currency ? [ev('currency', `All prices in ${q.currency}`)] : []),
      ...(q.validity ? [ev('validity', `Validity: ${q.validity}`)] : []),
      ...(q.total ? [ev('total', `Total ${q.total}`)] : []),
    ],
    lines,
  }
  return { body, answer: { quotes: [quote], doubts: [] } }
}

export function recordedAi(answer: CaptureOutput): ActionAi {
  return {
    call: async (args) =>
      ({
        ok: true,
        value: toApi(answer),
        usage: {},
        costUsd: '0.000000',
        stopReason: 'end_turn',
        model: args.model ?? 'claude-sonnet-5-5',
        attempts: 1,
        callIds: [],
      }) as unknown as StructuredResult<never>,
  }
}

/** load → capture (recorded answer) → persist, as ops.quote.capture does. */
export async function captureReply(
  messageId: string,
  answer: CaptureOutput,
  now = new Date()
): Promise<{ step: CaptureStepOut; persisted: PersistResult }> {
  const ctx = await loadMessageCapture(messageId, now)
  if (!ctx) throw new Error('no capture context')
  const step = await runCaptureStep(ctx, { ai: recordedAi(answer) })
  const persisted = await persistCapture(ctx, step, now)
  return { step, persisted }
}
