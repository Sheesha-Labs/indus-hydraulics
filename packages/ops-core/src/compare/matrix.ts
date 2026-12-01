import {
  compare,
  div,
  mul,
  round,
  sub,
  toDecimalString,
  type DecimalString,
} from '../money/decimal'

/**
 * The Compare matrix (S16-T02, board 148): enquiry lines × suppliers, one cell each. A cell is a quote (landed per
 * unit and per line, the supplier's own price and Incoterm, lead time, chips) or a word for why there is none.
 * Pure: the data layer passes rows; nothing here reads the clock (callers pass `today`).
 */
export type CellWord = 'not_asked' | 'regretted' | 'no_reply' | 'awaiting' | 'none'

export type CellChip =
  | 'validity_short'
  | 'late_vs_deadline'
  | 'alternative'
  | 'supplementary'
  | 'stale'
  | 'supplier_revised'
  | 'lesson'
  | 'blocked'
  | 'asked_no_change'

export interface CompareLine {
  id: string
  no: number
  description: string
  qty: DecimalString
  /** A terminal decision (not quoted, regretted, to follow) also counts as covered. */
  status?: string
}

export interface CompareSupplier {
  id: string
  name: string
  currency: string | null
}

export interface CompareQuote {
  quoteLineId: string
  quoteId: string
  enquiryLineId: string
  supplierId: string
  /** Null when the line is not landed yet (e.g. no FX lock). */
  landedUnitAed: DecimalString | null
  landedUnitQuote: DecimalString | null
  supplierUnitPrice: DecimalString | null
  currency: string | null
  incoterm: string | null
  incotermPlace: string | null
  leadWeeks: number | null
  kind: string
  isAlternativeMake?: boolean
  validUntil?: string | null
  stale?: boolean
  supplierRevised?: boolean
  lesson?: boolean
  blocked?: boolean
  askedNoChange?: boolean
}

export interface QuoteCell {
  kind: 'quote'
  quoteLineId: string
  quoteId: string
  landedUnitAed: DecimalString | null
  landedUnitQuote: DecimalString | null
  /** landed unit × qty, AED, 2 dp (scenario totals). */
  landedLineAed: DecimalString | null
  supplierUnitPrice: DecimalString | null
  currency: string | null
  incoterm: string | null
  incotermPlace: string | null
  leadWeeks: number | null
  meetsDeadline: boolean
  chips: CellChip[]
}

export type Cell = QuoteCell | { kind: 'word'; word: CellWord }

export interface CompareRow {
  line: CompareLine
  cells: Record<string, Cell>
  quoteCount: number
  /** (dearest − cheapest) / cheapest of the landed quotes, 1 dp; null under two quotes. */
  spreadPct: DecimalString | null
  cheapest: string | null
  fastest: string | null
}

export interface CompareMatrix {
  suppliers: CompareSupplier[]
  rows: CompareRow[]
  deadline: string | null
}

const DAY = 86_400_000

/** Lead weeks from `today` land on or before the deadline (unknown lead time is not called late). */
export function meetsDeadline(
  leadWeeks: number | null,
  today: string,
  deadline: string | null
): boolean {
  if (!deadline || leadWeeks == null) return true
  return (
    Date.parse(`${today}T00:00:00Z`) + leadWeeks * 7 * DAY <= Date.parse(`${deadline}T00:00:00Z`)
  )
}

const pctDiff = (hi: DecimalString, lo: DecimalString): DecimalString =>
  toDecimalString(round(div(mul(sub(hi, lo), '100'), lo), 1), 1)

export function buildCompareMatrix(i: {
  lines: readonly CompareLine[]
  suppliers: readonly CompareSupplier[]
  quotes: readonly CompareQuote[]
  /** Why a supplier has no quote for a line: from the RFQ recipients. Missing = not asked. */
  words: readonly { enquiryLineId: string; supplierId: string; word: CellWord }[]
  deadline: string | null
  today: string
}): CompareMatrix {
  const wordOf = new Map(i.words.map((w) => [`${w.enquiryLineId}:${w.supplierId}`, w.word]))
  const rows = i.lines.map((line): CompareRow => {
    const cells: Record<string, Cell> = {}
    const quoted: { s: string; c: QuoteCell }[] = []
    for (const s of i.suppliers) {
      const q = i.quotes.find((x) => x.enquiryLineId === line.id && x.supplierId === s.id)
      if (!q) {
        cells[s.id] = { kind: 'word', word: wordOf.get(`${line.id}:${s.id}`) ?? 'not_asked' }
        continue
      }
      const meets = meetsDeadline(q.leadWeeks, i.today, i.deadline)
      const chips: CellChip[] = []
      if (q.blocked) chips.push('blocked')
      if (q.validUntil && i.deadline && q.validUntil < i.deadline) chips.push('validity_short')
      if (!meets) chips.push('late_vs_deadline')
      if (q.kind === 'alternative' || q.isAlternativeMake) chips.push('alternative')
      if (q.kind === 'supplementary') chips.push('supplementary')
      if (q.stale) chips.push('stale')
      if (q.supplierRevised) chips.push('supplier_revised')
      if (q.askedNoChange) chips.push('asked_no_change')
      if (q.lesson) chips.push('lesson')
      const cell: QuoteCell = {
        kind: 'quote',
        quoteLineId: q.quoteLineId,
        quoteId: q.quoteId,
        landedUnitAed: q.landedUnitAed,
        landedUnitQuote: q.landedUnitQuote,
        landedLineAed: q.landedUnitAed
          ? toDecimalString(round(mul(q.landedUnitAed, line.qty), 2), 2)
          : null,
        supplierUnitPrice: q.supplierUnitPrice,
        currency: q.currency,
        incoterm: q.incoterm,
        incotermPlace: q.incotermPlace,
        leadWeeks: q.leadWeeks,
        meetsDeadline: meets,
        chips,
      }
      cells[s.id] = cell
      if (!q.blocked) quoted.push({ s: s.id, c: cell })
    }
    const landed = quoted.filter((x) => x.c.landedUnitAed)
    const byCost = [...landed].sort((a, b) => compare(a.c.landedUnitAed!, b.c.landedUnitAed!))
    const byLead = [...quoted]
      .filter((x) => x.c.leadWeeks != null)
      .sort(
        (a, b) =>
          a.c.leadWeeks! - b.c.leadWeeks! ||
          compare(a.c.landedUnitAed ?? '0', b.c.landedUnitAed ?? '0')
      )
    return {
      line,
      cells,
      quoteCount: quoted.length,
      spreadPct:
        byCost.length >= 2
          ? pctDiff(byCost.at(-1)!.c.landedUnitAed!, byCost[0]!.c.landedUnitAed!)
          : null,
      cheapest: byCost[0]?.s ?? null,
      fastest: byLead[0]?.s ?? null,
    }
  })
  return { suppliers: [...i.suppliers], rows, deadline: i.deadline }
}

/** "6%": how much dearer `a` is than `b`, whole percent. */
export function dearerPct(a: DecimalString, b: DecimalString): string {
  return toDecimalString(round(div(mul(sub(a, b), '100'), b), 0), 0)
}

export const isQuoteCell = (c: Cell | undefined): c is QuoteCell => c?.kind === 'quote'
