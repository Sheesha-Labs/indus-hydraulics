import type { opsDb as OpsDb } from '@indus/ops-db'
import { setActor } from '../../assistant/write-tracked'
import { changeLineStatus } from '../../enquiry/transition'
import { seedSentRfq } from '../../sourcing/testing/chasing-seed'
import { computeLandedForQuote } from '../landed'

/**
 * S16 DB tests, e2e and parity data: one bearings RFQ (four lines) sent to four suppliers (the S14 seed), each
 * answering with a confirmed quote in its own currency with the FX locked at capture, landed in AED. Shaped like
 * board 148: two EUR suppliers on the first three lines (one late, one with short validity), a GBP and a USD
 * supplier on the last line, the fourth supplier offering an alternative make (board 150). Invented names and figures (CLAUDE.md §12).
 */
const DAY = 86_400_000

type Ccy = 'EUR' | 'GBP' | 'USD'
const FX: Record<Ccy, string> = { EUR: '3.9810', GBP: '4.6402', USD: '3.6725' }

/** [supplier index, currency, incoterm, place, per line: [line index, price, lead weeks]]. */
const PLAN: ReadonlyArray<{
  s: number
  ccy: Ccy
  term: string
  place: string
  lines: ReadonlyArray<[number, string, number]>
  validDays?: number
  /** An alternative make offered on every line of this quote (board 150's deviation). */
  alternative?: string
}> = [
  {
    s: 0,
    ccy: 'EUR',
    term: 'EXW',
    place: 'Essen',
    lines: [
      [0, '10.40', 8],
      [1, '171.00', 10],
      [2, '13.80', 12],
    ],
    validDays: 20,
  },
  {
    s: 1,
    ccy: 'EUR',
    term: 'FCA',
    place: 'Brescia',
    lines: [
      [0, '11.20', 6],
      [1, '162.00', 7],
      [2, '14.50', 8],
    ],
  },
  { s: 2, ccy: 'GBP', term: 'FCA', place: 'Leeds', lines: [[3, '65.50', 6]] },
  {
    s: 3,
    ccy: 'USD',
    term: 'FCA',
    place: 'Houston',
    lines: [[3, '82.00', 5]],
    alternative: 'Example Make AX-520',
  },
]

export interface CompareWorld {
  ref: string
  enquiryId: string
  lineIds: string[]
  supplierIds: string[]
  quoteIds: string[]
  /** `${line index}:${supplier index}` → supplier quote line id. */
  cell: Record<string, string>
  /** The S14 seed underneath (mailboxes, client, contact) for tests that need the client's thread (S17). */
  sent: Awaited<ReturnType<typeof seedSentRfq>>
}

export async function seedCompareWorld(
  db: typeof OpsDb,
  opts: { tag: string; ref: string; now?: Date; deliveryPoint?: string }
): Promise<CompareWorld> {
  const now = opts.now ?? new Date()
  const s = await seedSentRfq(db, {
    tag: opts.tag,
    ref: opts.ref,
    group: 'Bearings',
    recipients: [0, 1, 2, 3].map((i) => ({ supplier: i, replyByDays: 2 })),
    now,
  })
  const rfqLines = await db.supplierRfqLine.findMany({
    where: { rfqId: s.rfqId },
    orderBy: { position: 'asc' },
    select: { lineId: true },
  })
  const lineIds = rfqLines.map((l) => l.lineId)
  await db.enquiry.update({
    where: { id: s.enquiryId },
    data: {
      requiredBy: new Date(new Date(now.getTime() + 70 * DAY).toISOString().slice(0, 10)),
      deliveryPoint: opts.deliveryPoint ?? 'Delivery point',
    },
  })
  const recipients = await db.supplierRfqRecipient.findMany({
    where: { id: { in: s.recipientIds } },
    select: { id: true, supplierId: true },
  })
  const supplierIds = s.recipientIds.map((id) => recipients.find((r) => r.id === id)!.supplierId)
  const quoteIds: string[] = []
  const cell: Record<string, string> = {}
  for (const p of PLAN) {
    const recipientId = s.recipientIds[p.s]!
    const q = await db.supplierQuote.create({
      data: {
        enquiryId: s.enquiryId,
        rfqId: s.rfqId,
        recipientId,
        supplierId: supplierIds[p.s]!,
        supplierRef: `Q-${opts.tag}-${p.s + 1}`,
        status: 'confirmed',
        currency: p.ccy,
        incoterm: p.term,
        incotermPlace: p.place,
        fxRateToAed: FX[p.ccy],
        fxLockedAt: new Date(now.getTime() - 3 * 3_600_000),
        fxRateDate: new Date(now.toISOString().slice(0, 10)),
        quoteDate: new Date(now.toISOString().slice(0, 10)),
        receivedAt: new Date(now.getTime() - 3 * 3_600_000),
        confirmedAt: now,
        ...(p.validDays
          ? {
              validUntil: new Date(
                new Date(now.getTime() + p.validDays * DAY).toISOString().slice(0, 10)
              ),
            }
          : {}),
      },
      select: { id: true },
    })
    quoteIds.push(q.id)
    for (const [li, price, wk] of p.lines) {
      const ql = await db.supplierQuoteLine.create({
        data: {
          quoteId: q.id,
          enquiryLineId: lineIds[li]!,
          unitPrice: price,
          printedUnitPrice: price,
          leadTimeDays: wk * 7,
          leadTimeText: `${wk} weeks`,
          kind: p.alternative ? 'alternative' : 'exact',
          ...(p.alternative ? { offeredMake: p.alternative, isAlternativeMake: true } : {}),
          mappingMethod: 'part_no',
          mappingConfidence: 'sure',
        },
        select: { id: true },
      })
      cell[`${li}:${p.s}`] = ql.id
    }
    await db.supplierRfqRecipient.update({
      where: { id: recipientId },
      data: { status: p.lines.length >= 3 ? 'quoted' : 'partial_quote', repliedAt: now },
    })
    await computeLandedForQuote(q.id)
  }
  return { ref: opts.ref, enquiryId: s.enquiryId, lineIds, supplierIds, quoteIds, cell, sent: s }
}

/**
 * Board 169's line (S16-T05): another group's RFQ sent to two suppliers who both regretted, and supplier research
 * for that group finished with no candidate. Returns the line's number.
 */
export async function seedNoSourceLine(
  db: typeof OpsDb,
  w: CompareWorld
): Promise<{ lineId: string; no: number }> {
  const line = await db.enquiryLine.findFirstOrThrow({
    where: { enquiryId: w.enquiryId, id: { notIn: w.lineIds }, tradeGroupId: { not: null } },
    orderBy: { no: 'asc' },
    select: { id: true, no: true, tradeGroupId: true },
  })
  const rfq = await db.supplierRfq.findFirstOrThrow({
    where: { enquiryId: w.enquiryId, tradeGroupId: line.tradeGroupId! },
    select: { id: true },
  })
  await db.supplierRfq.update({ where: { id: rfq.id }, data: { status: 'sent' } })
  await db.supplierRfqLine.upsert({
    where: { rfqId_lineId: { rfqId: rfq.id, lineId: line.id } },
    create: { rfqId: rfq.id, lineId: line.id, position: 1, qtyAsked: '1', sentDescription: 'line' },
    update: { droppedAt: null },
  })
  for (const s of w.supplierIds.slice(0, 2))
    await db.supplierRfqRecipient.create({
      data: {
        rfqId: rfq.id,
        supplierId: s,
        status: 'regretted',
        sentAt: new Date(),
        repliedAt: new Date(),
      },
    })
  const run = await db.researchRun.create({
    data: {
      enquiryId: w.enquiryId,
      briefs: {},
      capUsd: '5',
      status: 'done',
      groupIds: [line.tradeGroupId!],
    },
    select: { id: true },
  })
  await db.researchSweep.create({
    data: {
      runId: run.id,
      enquiryId: w.enquiryId,
      tradeGroupId: line.tradeGroupId!,
      region: 'uae',
      subCapUsd: '1',
      status: 'done',
      candidatesFound: 0,
    },
  })
  const cur = await db.enquiryLine.findUniqueOrThrow({
    where: { id: line.id },
    select: { status: true },
  })
  if (cur.status !== 'sourcing')
    await db.$transaction(async (tx) => {
      await setActor(tx, { kind: 'system' })
      await changeLineStatus(tx, { lineId: line.id, to: 'sourcing', actor: { kind: 'system' } })
    })
  return { lineId: line.id, no: line.no }
}
