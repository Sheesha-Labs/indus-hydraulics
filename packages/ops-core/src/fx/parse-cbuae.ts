import type { DecimalString } from '../money/decimal'
import { parsePrintedDecimal } from '../money/printed'
import { rateDiv, rateToString, rateToFixed } from './rate-decimal'

/**
 * The Central Bank of the UAE daily rate table (S15-T02, 08 §5). Pure, tolerant of markup: table rows are read
 * as text cells; a row is a currency (by ISO code or by its English name) and a printed rate in AED. The unit is
 * read from the row's own label ("Japanese Yen (100)", "per 100 units"); a rate is stored per 1 unit as printed
 * rate ÷ unit, at 10 places. A row with no unit label is read as per 1 and marked unlabelled; it is NEVER given
 * another unit by guess: the sanity check fails it when it sits ~100× from its previous per-1 rate.
 */
export interface CbuaeRow {
  currency: string
  printedRate: DecimalString
  quoteUnit: 1 | 100 | 1000
  /** Per 1 unit, 10 places. */
  aedPerUnit: string
  /** False when the page printed no unit for the row. */
  unitLabelled: boolean
}

export interface CbuaeTable {
  /** YYYY-MM-DD, as the page states it; null when the page states no date. */
  rateDate: string | null
  rows: CbuaeRow[]
}

const NAMES: Record<string, string> = {
  'us dollar': 'USD',
  euro: 'EUR',
  'pound sterling': 'GBP',
  'british pound': 'GBP',
  'japanese yen': 'JPY',
  'swiss franc': 'CHF',
  'chinese yuan': 'CNY',
  'chinese renminbi': 'CNY',
  'indian rupee': 'INR',
  'saudi riyal': 'SAR',
  'qatari riyal': 'QAR',
  'omani riyal': 'OMR',
  'kuwaiti dinar': 'KWD',
  'bahraini dinar': 'BHD',
  'singapore dollar': 'SGD',
  'hong kong dollar': 'HKD',
  'australian dollar': 'AUD',
  'canadian dollar': 'CAD',
  'swedish krona': 'SEK',
  'norwegian krone': 'NOK',
  'danish krone': 'DKK',
  'south korean won': 'KRW',
  'korean won': 'KRW',
  'malaysian ringgit': 'MYR',
  'thai baht': 'THB',
  'south african rand': 'ZAR',
  'egyptian pound': 'EGP',
  'pakistani rupee': 'PKR',
  'turkish lira': 'TRY',
  'new zealand dollar': 'NZD',
  'polish zloty': 'PLN',
  'russian ruble': 'RUB',
  'philippine peso': 'PHP',
  'indonesian rupiah': 'IDR',
  'bangladesh taka': 'BDT',
  'sri lanka rupee': 'LKR',
  'jordanian dinar': 'JOD',
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}

const strip = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#?\w+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export function tableRows(html: string): string[][] {
  const rows: string[][] = []
  for (const tr of html.matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi)) {
    const cells = [...tr[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => strip(m[1]!))
    if (cells.length) rows.push(cells)
  }
  return rows
}

/** A printed rate keeps up to 10 places ("0.024120", "3.6725"); money's 4-place reader would round it. */
function printedRate(cell: string): DecimalString | null {
  const t = cell.replace(/[\s,]/g, '')
  if (!/^\d+(\.\d{1,10})?$/.test(t)) return parsePrintedDecimal(cell, 'dot')
  return rateToString(rateToFixed(t)).replace(/0+$/, '').replace(/\.$/, '')
}

function currencyOf(label: string): string | null {
  const iso = /\b([A-Z]{3})\b/.exec(label)
  if (iso && Object.values(NAMES).includes(iso[1]!)) return iso[1]!
  const l = label.toLowerCase()
  for (const [name, code] of Object.entries(NAMES)) if (l.includes(name)) return code
  return null
}

function unitOf(label: string): 1 | 100 | 1000 | null {
  const m = /(?:\(|per\s+|\/\s*)(1|100|1,?000)\s*(?:\)|units?\b)/i.exec(label)
  if (!m) return null
  const n = Number(m[1]!.replace(',', ''))
  return n === 100 ? 100 : n === 1000 ? 1000 : 1
}

/** "18-11-2026", "18/11/2026", "18 Nov 2026", "2026-11-18" near "last updated" / "date". */
export function pageDate(text: string): string | null {
  const t = strip(text)
  const near =
    /(?:last updated|updated on|rates? (?:as )?(?:on|for)|date)[:\s]*([^|]{0,40})/i.exec(t)?.[1] ??
    t
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(near)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/.exec(near)
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  m = /\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})\b/.exec(near)
  if (m && MONTHS[m[2]!.toLowerCase()])
    return `${m[3]}-${String(MONTHS[m[2]!.toLowerCase()]).padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  return null
}

export function parseCbuaeTable(html: string): CbuaeTable {
  const rows: CbuaeRow[] = []
  for (const cells of tableRows(html)) {
    const label = cells.find((c) => currencyOf(c)) ?? null
    if (!label) continue
    const currency = currencyOf(label)!
    if (currency === 'AED' || rows.some((r) => r.currency === currency)) continue
    const rateCell = cells
      .filter((c) => c !== label)
      .find((c) => /^\d[\d.,]*$/.test(c.replace(/\s/g, '')))
    if (!rateCell) continue
    const printed = printedRate(rateCell)
    if (!printed || rateToFixed(printed) <= 0n) continue
    const unit = unitOf(cells.join(' '))
    rows.push({
      currency,
      printedRate: printed,
      quoteUnit: unit ?? 1,
      aedPerUnit: rateDiv(printed, String(unit ?? 1)),
      unitLabelled: unit !== null,
    })
  }
  return { rateDate: pageDate(html), rows }
}
