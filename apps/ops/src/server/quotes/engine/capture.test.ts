import type { StructuredResult } from '@indus/ops-ai'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  toApi,
  type CaptureOutput,
  type CapturedLineRaw,
  type CapturedQuoteRaw,
} from '../../assistant/prompts/capture-supplier-quote.v1'
import type { ActionAi } from '../../assistant/types'
import { parseEmail } from '../../intake/parse/email'
import { parsePdf } from '../../intake/parse/pdf'
import { uomTableOf } from '../../intake/units'
import {
  captureSupplierQuote,
  CAPTURE_ESCALATION_MODEL,
  CAPTURE_MODEL,
  mergeBodyTerms,
} from './capture'
import { portalLink, precheck, type CaptureSource } from './prechecks'

/** S15-T01a: the engine on generated fixtures with a recorded model answer. Invented names only. */
const UNITS = [
  { code: 'EA', label: 'Each', aliases: ['NOS', 'PCS', 'NO', 'PC'] },
  { code: 'SET', label: 'Set', aliases: ['SETS', 'KIT'] },
]
const TABLE = uomTableOf(UNITS)
const RULES = { escalatePages: 15, escalateUnsurePct: 20 }

function ai(answers: Record<string, CaptureOutput>) {
  const models: string[] = []
  const a: ActionAi = {
    call: async (args) => {
      models.push(args.model!)
      return {
        ok: true,
        value: toApi(answers[args.model!] ?? answers.default!),
        usage: {},
        costUsd: '0.010000',
        stopReason: 'end_turn',
        model: args.model!,
        attempts: 1,
        callIds: [args.model!],
      } as unknown as StructuredResult<never>
    },
  }
  return { a, models }
}

const ev = <F extends string>(field: F, quote: string, page: number | null = null) => ({
  field,
  quote,
  page,
  sheet: null,
  cellRef: null,
})

function line(p: Partial<CapturedLineRaw> & { position: number }): CapturedLineRaw {
  return {
    supplierItem: null,
    printedPartNo: null,
    make: null,
    description: null,
    qtyPrinted: null,
    uomPrinted: null,
    unitPricePrinted: null,
    per: 'piece',
    perQty: null,
    lineTotalPrinted: null,
    leadTimePrinted: null,
    stockPrinted: null,
    weightPrinted: null,
    volumePrinted: null,
    hsPrinted: null,
    conditions: [],
    mapsTo: null,
    lineState: 'quoted',
    promisedPrinted: null,
    evidence: [],
    doubts: [],
    ...p,
  }
}

function quote(p: Partial<CapturedQuoteRaw>): CapturedQuoteRaw {
  return {
    supplierQuoteNo: null,
    date: null,
    currencyPrinted: null,
    incoterm: null,
    place: null,
    validityPrinted: null,
    payment: null,
    origin: null,
    certification: null,
    packing: null,
    freight: null,
    moq: null,
    totalPrinted: null,
    state: 'full',
    evidence: [],
    lines: [],
    ...p,
  }
}

async function quotePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  const rows = [
    'Example Valve Co · Quotation EVC-Q-2041 · 18 Nov 2026',
    'Currency: USD   Terms: EXW Jebel Ali   Validity: 30 days',
    '1  Bearing 22320 CC/W33  4 NOS  USD 96.00  384.00  ex-stock',
    '2  Seal kit SK-90  6 NOS  USD 268.00  1,608.00  6-8 weeks',
    'Total USD 1,992.00',
  ]
  rows.forEach((t, i) => page.drawText(t, { x: 40, y: 800 - i * 20, size: 10, font }))
  return doc.save()
}

const pdfAnswer: CaptureOutput = {
  quotes: [
    quote({
      supplierQuoteNo: 'EVC-Q-2041',
      date: '18 Nov 2026',
      currencyPrinted: 'USD',
      incoterm: 'EXW Jebel Ali',
      validityPrinted: '30 days',
      totalPrinted: '1,992.00',
      evidence: [
        ev('supplierQuoteNo', 'Quotation EVC-Q-2041', 1),
        ev('currency', 'Currency: USD', 1),
        ev('incoterm', 'Terms: EXW Jebel Ali', 1),
        ev('validity', 'Validity: 30 days', 1),
        ev('total', 'Total USD 1,992.00', 1),
      ],
      lines: [
        line({
          position: 1,
          printedPartNo: '22320 CC/W33',
          description: 'Bearing',
          qtyPrinted: '4 NOS',
          unitPricePrinted: 'USD 96.00',
          lineTotalPrinted: '384.00',
          stockPrinted: 'ex-stock',
          mapsTo: { kind: 'line_no', value: '1' },
          evidence: [
            ev('partNo', 'Bearing 22320 CC/W33', 1),
            ev('qty', '4 NOS', 1),
            ev('unitPrice', 'USD 96.00', 1),
            ev('lineTotal', '384.00', 1),
          ],
        }),
        line({
          position: 2,
          printedPartNo: 'SK-90',
          description: 'Seal kit',
          qtyPrinted: '6 NOS',
          unitPricePrinted: 'USD 268.00',
          lineTotalPrinted: '1,608.00',
          leadTimePrinted: '6-8 weeks',
          evidence: [
            ev('partNo', 'Seal kit SK-90', 1),
            ev('qty', '6 NOS', 1),
            ev('unitPrice', 'USD 268.00', 1),
            ev('lineTotal', '1,608.00', 1),
          ],
        }),
      ],
    }),
  ],
  doubts: [],
}

async function pdfSource(): Promise<CaptureSource> {
  const bytes = await quotePdf()
  return {
    sourceId: '00000000-0000-0000-0000-0000000000f1',
    kind: 'file',
    filename: 'quotation.pdf',
    doc: await parsePdf(bytes),
    bytes,
    sha256: 'f'.repeat(64),
  }
}

function bodySource(text: string): CaptureSource {
  return {
    sourceId: '00000000-0000-0000-0000-0000000000b1',
    kind: 'body',
    filename: 'Email body',
    doc: parseEmail({ bodyText: text, bodyTextHash: 'h1', subject: 'RE: RFQ IH-RFQ-2611-P04' }),
    bytes: null,
    sha256: null,
  }
}

const input = (
  sources: CaptureSource[],
  a: ActionAi,
  extra: Partial<Parameters<typeof captureSupplierQuote>[0]> = {}
) => ({
  sources,
  freshBody: null,
  ai: a,
  today: 'Wednesday, 18 November 2026',
  anchor: new Date('2026-11-18T00:00:00Z'),
  units: UNITS,
  uomTable: TABLE,
  rfqRef: 'IH-RFQ-2611-P04',
  rfqLines: [],
  supplierCountry: 'AE',
  rules: RULES,
  ...extra,
})

describe('captureSupplierQuote · PDF quotation', () => {
  it('keeps printed values, parses by code, finds every quote in the PDF and checks totals', async () => {
    const { a, models } = ai({ default: pdfAnswer })
    const r = await captureSupplierQuote(input([await pdfSource()], a))
    expect(models).toEqual([CAPTURE_MODEL])
    expect(r.failure).toBeNull()
    const q = r.quotes[0]!
    expect(q).toMatchObject({
      supplierQuoteNo: 'EVC-Q-2041',
      quoteDate: '2026-11-18',
      currency: 'USD',
      incoterm: 'EXW',
      incotermPlace: 'Jebel Ali',
      validityDays: 30,
      total: '1992',
      totalsMatch: true,
      convention: 'dot',
    })
    expect(q.lines[0]).toMatchObject({
      unitPricePrinted: 'USD 96.00',
      unitPrice: '96',
      qty: '4',
      uom: 'EA',
      lineTotal: '384',
      stock: 'ex_stock',
      leadTimeDays: 0,
      confidence: 'sure',
    })
    expect(q.lines[1]).toMatchObject({ unitPrice: '268', leadTimeDays: 56, stock: 'production' })
    const priceSpan = q.spans[q.lines[0]!.spanIdx.unitPrice!]!
    expect(priceSpan).toMatchObject({ sourceKind: 'pdf', page: 1, resolved: 'exact' })
    expect(priceSpan.bbox).not.toBeNull()
    expect(q.hints).toEqual([])
  })
})

describe('captureSupplierQuote · currency and decimals', () => {
  it('no printed currency → null, a currency_unclear hint, no price written (never from the country)', async () => {
    const body = 'Dear Sir,\n\nItem 1 Ball valve 2" 10 nos @ 140.00 each.\n\nRegards'
    const ans: CaptureOutput = {
      quotes: [
        quote({
          lines: [
            line({
              position: 1,
              description: 'Ball valve 2"',
              qtyPrinted: '10 nos',
              unitPricePrinted: '140.00',
              evidence: [
                ev('description', 'Ball valve 2"'),
                ev('qty', '10 nos'),
                ev('unitPrice', '140.00'),
              ],
            }),
          ],
        }),
      ],
      doubts: [{ field: 'currency', question: 'Which currency are these prices in?' }],
    }
    const { a } = ai({ default: ans })
    const r = await captureSupplierQuote(input([bodySource(body)], a))
    const q = r.quotes[0]!
    expect(q.currency).toBeNull()
    expect(q.hints.map((h) => h.kind)).toContain('currency_unclear')
    expect(q.lines[0]).toMatchObject({
      unitPricePrinted: '140.00',
      unitPrice: null,
      unitPriceReading: '140',
      confidence: 'unsure',
      unreadable: true,
    })
    expect(q.spans[q.lines[0]!.spanIdx.unitPrice!]).toMatchObject({
      sourceKind: 'email',
      resolved: 'exact',
    })
  })

  it('European decimals per set of 2: printed kept, no unit price until a person decides the basis', async () => {
    const body =
      'Angebot 77-12\nPos 1 Kupplung KX-40, 1.385,00 EUR per set of 2, 3 sets, total 4.155,00 EUR'
    const ans: CaptureOutput = {
      quotes: [
        quote({
          supplierQuoteNo: '77-12',
          currencyPrinted: 'EUR',
          totalPrinted: '4.155,00',
          evidence: [ev('currency', '1.385,00 EUR'), ev('supplierQuoteNo', 'Angebot 77-12')],
          lines: [
            line({
              position: 1,
              printedPartNo: 'KX-40',
              description: 'Kupplung',
              qtyPrinted: '3 sets',
              unitPricePrinted: '1.385,00',
              per: 'set',
              perQty: '2',
              lineTotalPrinted: '4.155,00',
              evidence: [
                ev('partNo', 'Kupplung KX-40'),
                ev('qty', '3 sets'),
                ev('unitPrice', '1.385,00 EUR per set of 2'),
                ev('lineTotal', 'total 4.155,00 EUR'),
              ],
            }),
          ],
        }),
      ],
      doubts: [],
    }
    const { a } = ai({ default: ans })
    const r = await captureSupplierQuote(input([bodySource(body)], a))
    const q = r.quotes[0]!
    expect(q.convention).toBe('comma')
    expect(q.totalsMatch).toBe(true)
    expect(q.lines[0]).toMatchObject({
      unitPricePrinted: '1.385,00',
      unitPrice: null,
      unitPriceReading: '1385',
      priceBasis: 'set',
      basisQty: '2',
      conversionNote: 'EUR 1.385,00 per set of 2 → 692.50 per piece',
    })
    expect(q.hints).toEqual([expect.objectContaining({ kind: 'price_basis_conversion', line: 0 })])
  })

  it('two quotations in one message stay separate', async () => {
    const body = 'Q-1 USD: item A 10.00\nQ-2 EUR: item B 20,50'
    const mk = (no: string, ccy: string, price: string, desc: string) =>
      quote({
        supplierQuoteNo: no,
        currencyPrinted: ccy,
        evidence: [ev('currency', `${no} ${ccy}`)],
        lines: [
          line({
            position: 1,
            description: desc,
            unitPricePrinted: price,
            evidence: [ev('description', desc), ev('unitPrice', price)],
          }),
        ],
      })
    const { a } = ai({
      default: {
        quotes: [mk('Q-1', 'USD', '10.00', 'item A'), mk('Q-2', 'EUR', '20,50', 'item B')],
        doubts: [],
      },
    })
    const r = await captureSupplierQuote(input([bodySource(body)], a))
    expect(r.quotes.map((q) => [q.supplierQuoteNo, q.currency])).toEqual([
      ['Q-1', 'USD'],
      ['Q-2', 'EUR'],
    ])
  })

  it('a mostly Unsure Sonnet read is read again on Opus', async () => {
    const body = 'item A 10.00'
    const unsure = {
      quotes: [
        quote({
          lines: [
            line({
              position: 1,
              description: 'item A',
              unitPricePrinted: '10.00',
              evidence: [ev('description', 'item A')],
            }),
          ],
        }),
      ],
      doubts: [],
    }
    const { a, models } = ai({ [CAPTURE_MODEL]: unsure, [CAPTURE_ESCALATION_MODEL]: unsure })
    const r = await captureSupplierQuote(input([bodySource(body)], a))
    expect(models).toEqual([CAPTURE_MODEL, CAPTURE_ESCALATION_MODEL])
    expect(r.escalated).toBe('unsure_share')
  })
})

describe('prechecks before any model call', () => {
  it('a password-protected file is not read', async () => {
    const { a, models } = ai({})
    const locked: CaptureSource = {
      sourceId: 'x',
      kind: 'file',
      filename: 'offer.pdf',
      doc: { kind: 'password_protected' },
      bytes: null,
      sha256: null,
    }
    const r = await captureSupplierQuote(input([locked], a))
    expect(models).toEqual([])
    expect(r.prechecks).toEqual([{ kind: 'password_protected', files: ['offer.pdf'] }])
  })

  it('a portal link with no attachment is a task, never followed', async () => {
    const body = 'Your quote is ready on our supplier portal: https://portal.example.test/q/123'
    expect(portalLink(body)).toBe('https://portal.example.test/q/123')
    const { a, models } = ai({})
    const r = await captureSupplierQuote(input([bodySource(body)], a, { freshBody: body }))
    expect(models).toEqual([])
    expect(r.prechecks).toEqual([{ kind: 'portal_link', url: 'https://portal.example.test/q/123' }])
  })

  it('counts pages for escalation and lists files before the body', async () => {
    const pre = precheck([bodySource('hello 1'), await pdfSource()], null)
    expect(pre.pages).toBe(1)
    expect(pre.readable.map((s) => s.kind)).toEqual(['file', 'body'])
  })
})

describe('mergeBodyTerms', () => {
  it('terms written in the body fill the attachment quote', async () => {
    const { a } = ai({ default: pdfAnswer })
    const r = await captureSupplierQuote(input([await pdfSource()], a))
    const q = { ...r.quotes[0]!, payment: null, sourceIndex: 0 }
    const b = {
      ...r.quotes[0]!,
      lines: [],
      payment: '30 days net',
      sourceIndex: 1,
      spans: [],
      headerSpanIdx: {},
    }
    const merged = mergeBodyTerms([q, b], 1)
    expect(merged).toHaveLength(1)
    expect(merged[0]!.payment).toBe('30 days net')
  })
})
