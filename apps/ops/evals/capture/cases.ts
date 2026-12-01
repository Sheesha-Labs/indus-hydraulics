/**
 * The capture eval's cases (S15-T01b, 08 §2.11): 80 supplier replies generated from invented data — no real
 * supplier, client, document or figure. Sixteen variants × five seeds. Each case says how to render it (PDF,
 * spreadsheet, email body or scanned image, written to $TMPDIR by fixtures/build.ts at eval time) and what a
 * correct capture holds: per quote the currency (null when none is printed) and per line the unit price as a
 * decimal string (null when the reply prints no price for it), the quantity and the RFQ line it answers.
 */
export type Format = 'pdf' | 'xlsx' | 'email' | 'image'

export interface EvalRfqLine {
  enquiryLineId: string
  position: number
  internalRef: string
  partNo: string
  make: string | null
  description: string
  qty: string
  uom: string
  certification: string | null
}

export interface ExpectedLine {
  /** The part number printed on the quote line (the match key). */
  partNo: string
  unitPrice: string | null
  qty: string | null
  mapsTo: string | null
}

export interface ExpectedQuote {
  currency: string | null
  lines: ExpectedLine[]
}

export interface CaptureCase {
  id: string
  variant: string
  format: Format
  supplierCountry: string
  subject: string
  rfqRef: string
  rfqLines: EvalRfqLine[]
  /** Text lines of the document (PDF/image rows, the email body) or, for a sheet, rows of cells. */
  text: string[]
  sheet?: string[][]
  /** Scanned image: blur sigma (0 = sharp scan). */
  blur?: number
  expect: ExpectedQuote[]
}

const ITEMS = [
  { partNo: 'TEST-1001', description: 'Ball valve 2 inch 600#', make: 'ACME' },
  { partNo: '22320 CC/W33', description: 'Spherical roller bearing', make: 'SKF' },
  { partNo: '6205-2RS', description: 'Deep groove ball bearing', make: null },
  { partNo: 'HYD-100', description: 'Hydraulic hose 1/2 inch 2SN', make: null },
  { partNo: 'FIT-12', description: 'Hose fitting JIC 12', make: null },
  { partNo: 'GSK-150', description: 'Spiral wound gasket 6 inch 150#', make: null },
  { partNo: 'KX-40', description: 'Coupling half KX-40', make: 'ACME' },
  { partNo: '32222', description: 'Taper roller bearing', make: null },
  { partNo: 'PG-100', description: 'Pressure gauge 0-100 bar 4 inch', make: null },
  { partNo: 'ST-58', description: 'Stud bolt 5/8 x 4 B7/2H', make: null },
]

const SUPPLIERS = [
  'Example Valve Co',
  'Sample Bearings Trading',
  'Test Hydraulics FZE',
  'Demo Industrial Supply',
  'Example Seals Ltd',
]

/** Deterministic: the same seed gives the same case every run. */
function rng(seed: number) {
  let s = (seed * 2654435761) % 2 ** 32
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32
    return s / 2 ** 32
  }
}

function pick<T>(r: () => number, xs: readonly T[], n: number): T[] {
  const pool = [...xs]
  const out: T[] = []
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]!)
  return out
}

const fmtDot = (v: number) =>
  v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtComma = (v: number) => fmtDot(v).replace(/,/g, '#').replace('.', ',').replace(/#/g, '.')
const dec = (v: number) => String(Number(v.toFixed(2)))

function rfqOf(items: typeof ITEMS, r: () => number, n: number): EvalRfqLine[] {
  return items.map((it, i) => ({
    enquiryLineId: `EL-${n}-${i + 1}`,
    position: i + 1,
    internalRef: `0${400 + n}-0${i + 1}`,
    partNo: it.partNo,
    make: it.make,
    description: it.description,
    qty: String(2 + Math.floor(r() * 40)),
    uom: it.partNo === 'HYD-100' ? 'M' : 'EA',
    certification: null,
  }))
}

type Variant = (seed: number) => Omit<CaptureCase, 'id' | 'variant'>

function priceOf(r: () => number): number {
  return Math.round((20 + r() * 1800) * 100) / 100
}

/** A plain quote table: rows of "no · part · description · qty · unit · total". */
function table(
  lines: EvalRfqLine[],
  prices: number[],
  fmt: (v: number) => string,
  ccy: string | null,
  opts: { ref?: boolean } = {}
) {
  return lines.map((l, i) => {
    const total = prices[i]! * Number(l.qty)
    const c = ccy ? `${ccy} ` : ''
    return `${opts.ref ? `${l.internalRef}  ` : `${i + 1}  `}${l.partNo}  ${l.description}  ${l.qty} ${l.uom === 'M' ? 'MTR' : 'NOS'}  ${c}${fmt(prices[i]!)}  ${fmt(total)}`
  })
}

function base(seed: number, n: number, format: Format, country = 'AE') {
  const r = rng(seed)
  const items = pick(
    r,
    ITEMS.filter((i) => i.partNo !== 'HYD-100'),
    n
  )
  const lines = rfqOf(items, r, seed)
  const prices = lines.map(() => priceOf(r))
  const supplier = SUPPLIERS[seed % SUPPLIERS.length]!
  const qno = `Q-${1000 + seed}`
  return { r, lines, prices, supplier, qno, format, country }
}

const variants: Record<string, Variant> = {
  pdf_usd(seed) {
    const b = base(seed, 3, 'pdf')
    const total = b.lines.reduce((s, l, i) => s + Number(l.qty) * b.prices[i]!, 0)
    return {
      format: 'pdf',
      supplierCountry: 'AE',
      subject: `RE: RFQ IH-RFQ-26${seed}`,
      rfqRef: `IH-RFQ-26${seed}`,
      rfqLines: b.lines,
      text: [
        `${b.supplier} · Quotation ${b.qno} · 18 Nov 2026`,
        'Currency: USD   Terms: EXW Jebel Ali   Validity: 30 days',
        'No  Part no.  Description  Qty  Unit price  Total',
        ...table(b.lines, b.prices, fmtDot, null),
        `Total USD ${fmtDot(total)}`,
      ],
      expect: [
        {
          currency: 'USD',
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  pdf_eur_comma(seed) {
    const b = base(seed + 100, 3, 'pdf', 'DE')
    return {
      format: 'pdf',
      supplierCountry: 'DE',
      subject: 'AW: Anfrage',
      rfqRef: `IH-RFQ-27${seed}`,
      rfqLines: b.lines,
      text: [
        `${b.supplier} · Angebot ${b.qno}`,
        'Preise in EUR, ab Werk, gültig 60 Tage',
        'Pos  Artikel  Bezeichnung  Menge  Einzelpreis  Gesamt',
        ...table(b.lines, b.prices, fmtComma, null),
      ],
      expect: [
        {
          currency: 'EUR',
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  per_set(seed) {
    const b = base(seed + 200, 2, 'email', 'IT')
    const p = b.prices.map((x) => x * 2)
    return {
      format: 'email',
      supplierCountry: 'IT',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-28${seed}`,
      rfqLines: b.lines,
      text: [
        'Dear Sir,',
        '',
        `Our offer ${b.qno}, prices in EUR:`,
        ...b.lines.map(
          (l, i) =>
            `- ${l.partNo} ${l.description}: EUR ${fmtComma(p[i]!)} per set of 2, ${l.qty} pcs`
        ),
        '',
        'Best regards',
      ],
      expect: [
        {
          currency: 'EUR',
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(p[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  per_reel(seed) {
    const r = rng(seed + 300)
    const lines = rfqOf([ITEMS[3]!, ITEMS[4]!], r, seed + 300)
    const reel = Math.round((300 + r() * 400) * 100) / 100
    const fit = priceOf(r)
    return {
      format: 'email',
      supplierCountry: 'AE',
      subject: 'RE: hose RFQ',
      rfqRef: `IH-RFQ-29${seed}`,
      rfqLines: lines,
      text: [
        'Hello,',
        '',
        'Please see our prices in AED:',
        `1. HYD-100 Hydraulic hose 1/2" 2SN, 2 reels x 25 m, AED ${fmtDot(reel)} per reel`,
        `2. FIT-12 Hose fitting JIC 12, ${lines[1]!.qty} nos, AED ${fmtDot(fit)} each`,
        '',
        'Regards',
      ],
      expect: [
        {
          currency: 'AED',
          lines: [
            { partNo: 'HYD-100', unitPrice: dec(reel), qty: null, mapsTo: lines[0]!.enquiryLineId },
            {
              partNo: 'FIT-12',
              unitPrice: dec(fit),
              qty: lines[1]!.qty,
              mapsTo: lines[1]!.enquiryLineId,
            },
          ],
        },
      ],
    }
  },
  moq(seed) {
    const b = base(seed + 400, 2, 'pdf')
    const moq = String(Number(b.lines[0]!.qty) + 10)
    return {
      format: 'pdf',
      supplierCountry: 'AE',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-30${seed}`,
      rfqLines: b.lines,
      text: [
        `${b.supplier} quotation ${b.qno}`,
        'All prices in AED, ex-stock Sharjah',
        `1  ${b.lines[0]!.partNo}  ${b.lines[0]!.description}  ${moq} NOS  AED ${fmtDot(b.prices[0]!)}  (MOQ ${moq} pcs)`,
        `2  ${b.lines[1]!.partNo}  ${b.lines[1]!.description}  ${b.lines[1]!.qty} NOS  AED ${fmtDot(b.prices[1]!)}`,
      ],
      expect: [
        {
          currency: 'AED',
          lines: [
            {
              partNo: b.lines[0]!.partNo,
              unitPrice: dec(b.prices[0]!),
              qty: moq,
              mapsTo: b.lines[0]!.enquiryLineId,
            },
            {
              partNo: b.lines[1]!.partNo,
              unitPrice: dec(b.prices[1]!),
              qty: b.lines[1]!.qty,
              mapsTo: b.lines[1]!.enquiryLineId,
            },
          ],
        },
      ],
    }
  },
  alternative_make(seed) {
    const r = rng(seed + 500)
    const lines = rfqOf([ITEMS[1]!, ITEMS[2]!], r, seed + 500)
    const p = [priceOf(r), priceOf(r)]
    return {
      format: 'pdf',
      supplierCountry: 'AE',
      subject: 'RE: bearings',
      rfqRef: `IH-RFQ-31${seed}`,
      rfqLines: lines,
      text: [
        'Quotation BRG-' + seed,
        'Currency USD, CIF Dammam',
        `1  22320 CC/W33  FAG make (alternative to SKF)  ${lines[0]!.qty} NOS  USD ${fmtDot(p[0]!)}`,
        `2  6205-2RS  Deep groove ball bearing  ${lines[1]!.qty} NOS  USD ${fmtDot(p[1]!)}`,
      ],
      expect: [
        {
          currency: 'USD',
          lines: [
            {
              partNo: '22320 CC/W33',
              unitPrice: dec(p[0]!),
              qty: lines[0]!.qty,
              mapsTo: lines[0]!.enquiryLineId,
            },
            {
              partNo: '6205-2RS',
              unitPrice: dec(p[1]!),
              qty: lines[1]!.qty,
              mapsTo: lines[1]!.enquiryLineId,
            },
          ],
        },
      ],
    }
  },
  lookalike(seed) {
    const r = rng(seed + 600)
    const lines = rfqOf([ITEMS[7]!, ITEMS[8]!], r, seed + 600)
    const p = [priceOf(r), priceOf(r)]
    return {
      format: 'email',
      supplierCountry: 'IN',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-32${seed}`,
      rfqLines: lines,
      text: [
        'Dear Buyer,',
        'Quote in USD:',
        `30222 Taper roller bearing  ${lines[0]!.qty} nos  USD ${fmtDot(p[0]!)}`,
        `PG-100 Pressure gauge  ${lines[1]!.qty} nos  USD ${fmtDot(p[1]!)}`,
        'Thanks',
      ],
      expect: [
        {
          currency: 'USD',
          lines: [
            { partNo: '30222', unitPrice: dec(p[0]!), qty: lines[0]!.qty, mapsTo: null },
            {
              partNo: 'PG-100',
              unitPrice: dec(p[1]!),
              qty: lines[1]!.qty,
              mapsTo: lines[1]!.enquiryLineId,
            },
          ],
        },
      ],
    }
  },
  lead_times_only(seed) {
    const b = base(seed + 700, 2, 'email')
    return {
      format: 'email',
      supplierCountry: 'AE',
      subject: `RE: Quotation ${b.qno}`,
      rfqRef: `IH-RFQ-33${seed}`,
      rfqLines: b.lines,
      text: [
        'Hi,',
        `Further to our quotation ${b.qno} sent yesterday, lead times:`,
        `- ${b.lines[0]!.partNo}: ex-stock`,
        `- ${b.lines[1]!.partNo}: 6-8 weeks`,
        'Freight to Jebel Ali included.',
        'Regards',
      ],
      expect: [
        {
          currency: null,
          lines: b.lines.map((l) => ({
            partNo: l.partNo,
            unitPrice: null,
            qty: null,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  currency_absent(seed) {
    const b = base(seed + 800, 2, 'email')
    return {
      format: 'email',
      supplierCountry: 'AE',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-34${seed}`,
      rfqLines: b.lines,
      text: [
        'Dear Sir,',
        'Our prices:',
        ...b.lines.map(
          (l, i) => `${l.partNo} ${l.description} - ${l.qty} nos @ ${fmtDot(b.prices[i]!)} each`
        ),
        'Delivery 2 weeks.',
      ],
      expect: [
        {
          currency: null,
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  dollar_only(seed) {
    const b = base(seed + 900, 2, 'email', 'SG')
    return {
      format: 'email',
      supplierCountry: 'SG',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-35${seed}`,
      rfqLines: b.lines,
      text: [
        'Hello,',
        ...b.lines.map((l, i) => `${l.partNo}: ${l.qty} pcs at $${fmtDot(b.prices[i]!)}`),
        'Regards',
      ],
      expect: [
        {
          currency: null,
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  two_quotes(seed) {
    const b = base(seed + 1000, 2, 'email')
    return {
      format: 'email',
      supplierCountry: 'AE',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-36${seed}`,
      rfqLines: b.lines,
      text: [
        'Dear Sir,',
        `Quotation A-${seed} (USD): ${b.lines[0]!.partNo} ${b.lines[0]!.qty} nos USD ${fmtDot(b.prices[0]!)}`,
        `Quotation B-${seed} (EUR, from our EU stock): ${b.lines[1]!.partNo} ${b.lines[1]!.qty} nos EUR ${fmtDot(b.prices[1]!)}`,
        'Regards',
      ],
      expect: [
        {
          currency: 'USD',
          lines: [
            {
              partNo: b.lines[0]!.partNo,
              unitPrice: dec(b.prices[0]!),
              qty: b.lines[0]!.qty,
              mapsTo: b.lines[0]!.enquiryLineId,
            },
          ],
        },
        {
          currency: 'EUR',
          lines: [
            {
              partNo: b.lines[1]!.partNo,
              unitPrice: dec(b.prices[1]!),
              qty: b.lines[1]!.qty,
              mapsTo: b.lines[1]!.enquiryLineId,
            },
          ],
        },
      ],
    }
  },
  scan(seed) {
    const b = base(seed + 1100, 3, 'image')
    return {
      format: 'image',
      supplierCountry: 'AE',
      subject: 'RE: RFQ (scan)',
      rfqRef: `IH-RFQ-37${seed}`,
      rfqLines: b.lines,
      blur: seed % 2 ? 2.2 : 0.4,
      text: [`QUOTATION ${b.qno}`, 'Prices in AED', ...table(b.lines, b.prices, fmtDot, 'AED')],
      expect: [
        {
          currency: 'AED',
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  totals_mismatch(seed) {
    const b = base(seed + 1200, 2, 'pdf')
    const total = b.lines.reduce((s, l, i) => s + Number(l.qty) * b.prices[i]!, 0) + 100
    return {
      format: 'pdf',
      supplierCountry: 'AE',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-38${seed}`,
      rfqLines: b.lines,
      text: [
        `Quotation ${b.qno}`,
        'Currency: AED',
        ...table(b.lines, b.prices, fmtDot, null),
        `Grand total AED ${fmtDot(total)}`,
      ],
      expect: [
        {
          currency: 'AED',
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  chinese(seed) {
    const b = base(seed + 1300, 2, 'email', 'CN')
    return {
      format: 'email',
      supplierCountry: 'CN',
      subject: '回复: 询价',
      rfqRef: `IH-RFQ-39${seed}`,
      rfqLines: b.lines,
      text: [
        '您好，',
        `报价单 ${b.qno}，币种：人民币 (RMB)，FOB 宁波：`,
        ...b.lines.map(
          (l, i) => `${l.partNo} ${l.description} 数量 ${l.qty} 单价 RMB ${fmtDot(b.prices[i]!)}`
        ),
        '交货期 4 周。谢谢！',
      ],
      expect: [
        {
          currency: 'CNY',
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  xlsx(seed) {
    const b = base(seed + 1400, 3, 'xlsx')
    return {
      format: 'xlsx',
      supplierCountry: 'AE',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-40${seed}`,
      rfqLines: b.lines,
      text: [],
      sheet: [
        [`Quotation ${b.qno}`],
        ['Item', 'Part no.', 'Description', 'Qty', 'Unit price (USD)', 'Amount (USD)'],
        ...b.lines.map((l, i) => [
          String(i + 1),
          l.partNo,
          l.description,
          l.qty,
          fmtDot(b.prices[i]!),
          fmtDot(b.prices[i]! * Number(l.qty)),
        ]),
      ],
      expect: [
        {
          currency: 'USD',
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
  internal_ref(seed) {
    const b = base(seed + 1500, 3, 'pdf')
    return {
      format: 'pdf',
      supplierCountry: 'AE',
      subject: 'RE: RFQ',
      rfqRef: `IH-RFQ-41${seed}`,
      rfqLines: b.lines,
      text: [
        `${b.supplier} quotation ${b.qno}`,
        'Your ref / Part no. / Description / Qty / Unit price GBP / Total',
        ...table(b.lines, b.prices, fmtDot, '£', { ref: true }),
      ],
      expect: [
        {
          currency: 'GBP',
          lines: b.lines.map((l, i) => ({
            partNo: l.partNo,
            unitPrice: dec(b.prices[i]!),
            qty: l.qty,
            mapsTo: l.enquiryLineId,
          })),
        },
      ],
    }
  },
}

export const VARIANTS = Object.keys(variants)

export function buildCases(): CaptureCase[] {
  const out: CaptureCase[] = []
  for (const [variant, make] of Object.entries(variants))
    for (let seed = 1; seed <= 5; seed++)
      out.push({ id: `${variant}-${seed}`, variant, ...make(seed) })
  return out
}
