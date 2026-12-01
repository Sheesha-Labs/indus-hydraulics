import { opsDb as db } from '@indus/ops-db'
import {
  attachPdf,
  captureReply,
  inboundReply,
  replyFor,
  seedQuoteRfq,
} from '../../src/server/quotes/testing/quote-seed'

/**
 * S15 e2e and parity: one enquiry with an RFQ sent to four suppliers and their captured replies, built down the
 * real capture path (load → engine with a recorded model answer → persist) — boards 142 (a PDF quotation), 143
 * (exceptions), 144 (partial, regret, alternative, conditional), 145 (a revised v2) and 146 (validity and FX
 * against the client's decision date). Rates are entered as source 'manual' (insert-only, skipped when present).
 * Invented names and figures only.
 */
export interface QuoteWorld {
  enquiryRef: string
  enquiryId: string
  rfqRef: string
  pdfQuoteId: string
  v1QuoteId: string
  v2QuoteId: string
  exceptionsQuoteId: string
  statesQuoteId: string
}

const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10)
/** A printed date ("14 Nov 2026") d days from today, inside the FX lock window. */
const printed = (d: number) =>
  new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

async function rates() {
  const rows = [
    { currency: 'USD', printedRate: '3.6725', quoteUnit: 1, rateToAed: '3.6725' },
    { currency: 'EUR', printedRate: '3.9810', quoteUnit: 1, rateToAed: '3.981' },
    { currency: 'JPY', printedRate: '2.4120', quoteUnit: 100, rateToAed: '0.02412' },
  ]
  for (const d of [-3, -2, -1, 0])
    await db.fxRate.createMany({
      data: rows.map((r) => ({
        ...r,
        rateDate: new Date(`${day(d)}T00:00:00Z`),
        source: 'manual' as const,
        note: 'S15 test rate',
      })),
      skipDuplicates: true,
    })
}

export async function buildQuoteWorld(input: { tag: string; ref: string }): Promise<QuoteWorld> {
  await rates()
  const s = await seedQuoteRfq(db, {
    tag: input.tag,
    ref: input.ref,
    recipients: 4,
    group: 'Bearings',
  })
  await db.enquiry.update({
    where: { id: s.enquiryId },
    data: { decisionBy: new Date(`${day(20)}T00:00:00Z`) },
  })
  const n = s.lines.length

  // 142: a PDF quotation (a ruled table, one text run per cell), every line priced, terms printed.
  const qno = `EBC-Q-${input.tag.slice(-5).toUpperCase()}`
  const prices = ['412.00', '1,385.00', '598.00', '1,140.00']
  const leads = ['Ex-stock', '2 weeks', 'Ex-stock', '3 weeks']
  const head = [
    'EXAMPLE BEARING CO.',
    `QUOTATION No. ${qno}`,
    `Date: ${printed(0)}`,
    `Your ref: ${s.rfqRef}`,
  ]
  const table = [
    ['S/N', 'Item', 'Brand', 'Qty', 'Unit AED', 'Total AED', 'Delivery'],
    ...s.lines.map((l, i) => {
      const unit = prices[i % 4]!
      const total = (Number(unit.replace(/,/g, '')) * Number(l.qty)).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
      return [String(i + 1), l.partNo ?? `ITEM-${i + 1}`, 'Any', l.qty, unit, total, leads[i % 4]!]
    }),
  ]
  const foot = [
    'Terms: Price Ex-works Deira. Validity 30 days. Payment 100% advance.',
    'Packing included, delivery not included.',
  ]
  const ev = (field: string, quote: string) => ({
    field,
    quote,
    page: 1,
    sheet: null,
    cellRef: null,
  })
  const pdfAnswer = {
    quotes: [
      {
        supplierQuoteNo: qno,
        date: printed(0),
        currencyPrinted: 'Unit AED',
        incoterm: 'Ex-works Deira',
        place: null,
        validityPrinted: '30 days',
        payment: '100% advance',
        origin: null,
        certification: null,
        packing: 'Packing included',
        freight: 'delivery not included',
        moq: null,
        totalPrinted: null,
        state: 'full' as const,
        evidence: [
          ev('supplierQuoteNo', `QUOTATION No. ${qno}`),
          ev('date', `Date: ${printed(0)}`),
          ev('currency', 'Unit AED'),
          ev('validity', 'Validity 30 days'),
          ev('payment', 'Payment 100% advance'),
          ev('packing', 'Packing included'),
        ],
        lines: s.lines.map((l, i) => ({
          position: i + 1,
          supplierItem: String(i + 1),
          printedPartNo: l.partNo,
          make: null,
          description: l.description,
          qtyPrinted: l.qty,
          uomPrinted: null,
          unitPricePrinted: prices[i % 4]!,
          per: 'piece' as const,
          perQty: null,
          lineTotalPrinted: table[i + 1]![5]!,
          leadTimePrinted: leads[i % 4]!,
          stockPrinted: null,
          weightPrinted: null,
          volumePrinted: null,
          hsPrinted: null,
          conditions: [],
          mapsTo: { kind: 'line_no' as const, value: String(i + 1) },
          lineState: 'quoted' as const,
          promisedPrinted: null,
          evidence: [
            ev('partNo', l.partNo ?? ''),
            ev('qty', l.qty),
            ev('unitPrice', prices[i % 4]!),
            ev('lineTotal', table[i + 1]![5]!),
            ev('leadTime', leads[i % 4]!),
          ],
          doubts: [],
        })),
      },
    ],
    doubts: [],
  }
  const m0 = await inboundReply(
    db,
    s,
    'Dear Sir,\n\nPlease find our quotation attached.\n\nRegards',
    { recipient: 0 }
  )
  await attachPdf(db, m0, { head, table, foot }, `${qno.toLowerCase()}.pdf`)
  const a = await captureReply(m0, pdfAnswer as never)
  const pdfQuoteId = a.persisted.quotes[0]!.quoteId

  // 145: v1 then v2 on the same ref (USD), after a question in the thread.
  const no = `SSC-${input.tag.slice(-4).toUpperCase()}`
  const v1 = replyFor(s, {
    no,
    currency: 'USD',
    date: printed(-3),
    validity: '45 days',
    lines: s.lines.map((_, i) => ({ line: i, price: `${96 + i * 4}.00`, lead: ' 6-8 weeks' })),
  })
  const b1 = await captureReply(
    await inboundReply(db, s, v1.body, { recipient: 1, at: new Date(Date.now() - 3 * 86_400_000) }),
    v1.answer
  )
  // Compare had picked v1's first line before v2 arrived (board 145 "built on v1").
  const v1First = await db.supplierQuoteLine.findFirstOrThrow({
    where: { quoteId: b1.persisted.quotes[0]!.quoteId },
    orderBy: { createdAt: 'asc' },
  })
  await db.lineSelection.create({
    data: {
      enquiryLineId: v1First.enquiryLineId!,
      supplierQuoteLineId: v1First.id,
      selectedBy: 'user',
      scenario: 'custom',
    },
  })
  const v2 = replyFor(s, {
    no,
    currency: 'USD',
    date: printed(0),
    validity: '60 days',
    lines: s.lines.map((_, i) => ({ line: i, price: `${91 + i * 4}.00`, lead: ' 4 weeks' })),
  })
  const b2 = await captureReply(await inboundReply(db, s, v2.body, { recipient: 1 }), v2.answer)

  // 143: per set of 2 (EUR, European decimals), MOQ above the ask, a look-alike part.
  const ex = replyFor(s, {
    no: `EXA-${input.tag.slice(-4).toUpperCase()}`,
    currency: 'EUR',
    lines: [
      { line: 0, price: '1.385,00', per: 'set', perQty: '2' },
      {
        line: Math.min(1, n - 1),
        price: '96,00',
        qty: String(Number(s.lines[Math.min(1, n - 1)]!.qty) + 10),
        conditions: [`MOQ ${Number(s.lines[Math.min(1, n - 1)]!.qty) + 10} pcs`],
      },
      ...(n > 2 ? [{ line: 2, price: '598,00', partNo: lookalike(s.lines[2]!.partNo) }] : []),
    ],
  })
  const c = await captureReply(await inboundReply(db, s, ex.body, { recipient: 2 }), ex.answer)

  // 144: partial (to follow), regret, an alternative make and a condition (JPY).
  const st = replyFor(s, {
    no: `SDS-${input.tag.slice(-4).toUpperCase()}`,
    currency: 'JPY',
    lines: [
      { line: 0, price: '41200', make: 'OTHERMAKE', state: 'alternative' },
      ...(n > 1 ? [{ line: 1, state: 'to_follow' as const, promised: day(9) }] : []),
      ...(n > 2 ? [{ line: 2, state: 'regret' as const }] : []),
      ...(n > 3
        ? [{ line: 3, price: '12800', conditions: ['valid only if ordered with item 1'] }]
        : []),
    ],
  })
  const d = await captureReply(await inboundReply(db, s, st.body, { recipient: 3 }), st.answer)

  return {
    enquiryRef: s.seed.ref,
    enquiryId: s.enquiryId,
    rfqRef: s.rfqRef,
    pdfQuoteId,
    v1QuoteId: b1.persisted.quotes[0]!.quoteId,
    v2QuoteId: b2.persisted.quotes[0]!.quoteId,
    exceptionsQuoteId: c.persisted.quotes[0]!.quoteId,
    statesQuoteId: d.persisted.quotes[0]!.quoteId,
  }
}

/** One digit away from the asked part number (30222 vs 32222). */
function lookalike(p: string | null): string {
  return oneDigitOff(p ?? 'TEST-1001')
}

function oneDigitOff(s: string): string {
  const i = [...s].findIndex((ch) => /\d/.test(ch))
  if (i < 0) return `${s}X`
  const dgt = Number(s[i]) === 9 ? 8 : Number(s[i]) + 1
  return `${s.slice(0, i)}${dgt}${s.slice(i + 1)}`
}
