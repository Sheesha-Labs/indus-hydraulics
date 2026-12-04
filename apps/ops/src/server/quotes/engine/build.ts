import { resolveSpan, type SourceSpanDraft, type SpanSource } from '@indus/ops-ai'
import {
  checkTotals,
  detectDecimalConvention,
  includedFlag,
  normaliseUom,
  parseHsCode,
  parseLeadTime,
  parsePrintedDate,
  parsePrintedDecimal,
  parseQuantity,
  parseValidity,
  parseVolumeM3,
  parseWeightKg,
  quoteLineConfidence,
  readCurrency,
  toPerPiece,
  type DecimalConvention,
  type DecimalString,
  type PriceBasis,
  type QuoteConfidence,
  type SpanState,
  type StockReading,
  type UomTable,
} from '@indus/ops-core'
import type {
  CaptureOutput,
  CapturedLineRaw,
  CapturedQuoteRaw,
  HeaderField,
  LineField,
} from '../../assistant/prompts/capture-supplier-quote.v1'

/**
 * The verify half of #17 (S15-T01a). Pure: the model's printed strings → values code vouches for. Every number is
 * parsed under the document's one decimal convention; the currency comes from what is printed; every quote is
 * found again in its source (a span) or the value is Unsure; totals are checked; confidence is code's. Unsure
 * values are never given a parsed value here — the caller turns them into exception cards.
 */
export type HintKind =
  'currency_unclear' | 'unreadable_value' | 'total_mismatch' | 'price_basis_conversion'

export interface ExceptionHint {
  kind: HintKind
  /** Index into `lines`, or null for the whole quote. */
  line: number | null
  details: Record<string, unknown>
}

export interface CapturedLine {
  position: number
  supplierItemNo: string | null
  offeredPartNo: string | null
  offeredMake: string | null
  description: string | null
  lineState: CapturedLineRaw['lineState']
  qtyPrinted: string | null
  qty: DecimalString | null
  uomPrinted: string | null
  uom: string | null
  unitPricePrinted: string | null
  /** Parsed, and only when the line is Sure or Likely. */
  unitPrice: DecimalString | null
  /** Parsed whatever the confidence: what exception options compute from. Never written as the price. */
  unitPriceReading: DecimalString | null
  priceBasis: PriceBasis
  basisQty: DecimalString | null
  perPiece: DecimalString | null
  conversionNote: string | null
  lineTotalPrinted: string | null
  lineTotal: DecimalString | null
  leadTimeText: string | null
  leadTimeDays: number | null
  stock: StockReading
  weightKg: DecimalString | null
  volumeM3: DecimalString | null
  hsCode: string | null
  conditions: string[]
  promisedBy: string | null
  mapsTo: CapturedLineRaw['mapsTo']
  /** field → index into the quote's `spans`. */
  spanIdx: Partial<Record<LineField, number>>
  confidence: QuoteConfidence
  reasons: string[]
  doubts: Array<{ field: string; question: string }>
  unreadable: boolean
}

export interface CapturedQuote {
  sourceIndex: number
  supplierQuoteNo: string | null
  quoteDate: string | null
  currencyPrinted: string | null
  currency: string | null
  currencyNote: string | null
  incoterm: string | null
  incotermPlace: string | null
  validityPrinted: string | null
  validityDays: number | null
  validUntil: string | null
  payment: string | null
  origin: string | null
  certification: string | null
  packingText: string | null
  packingIncluded: boolean | null
  freightText: string | null
  freightIncluded: boolean | null
  moqText: string | null
  totalPrinted: string | null
  total: DecimalString | null
  totalsMatch: boolean | null
  state: CapturedQuoteRaw['state']
  convention: DecimalConvention
  headerSpanIdx: Partial<Record<HeaderField, number>>
  lines: CapturedLine[]
  hints: ExceptionHint[]
  doubts: Array<{ field: string; question: string }>
  spans: SourceSpanDraft[]
}

const INCOTERM = /\b(EXW|FCA|FAS|FOB|CFR|CNF|CIF|CPT|CIP|DAP|DPU|DDP)\b/i

function stateOf(d: SourceSpanDraft | undefined): SpanState {
  return d ? d.resolved : 'none'
}

/** Every printed number in the document, for the one convention vote. */
function numbersOf(q: CapturedQuoteRaw): string[] {
  return [
    q.totalPrinted,
    ...q.lines.flatMap((l) => [
      l.qtyPrinted,
      l.unitPricePrinted,
      l.lineTotalPrinted,
      l.weightPrinted,
      l.volumePrinted,
      l.perQty,
    ]),
  ].filter((v): v is string => !!v && /\d/.test(v))
}

/** "Ex-works", "ex works" are EXW as printed in words. */
const EX_WORKS = /\bex[\s-]?works\b/i

function incotermOf(q: CapturedQuoteRaw): { term: string | null; place: string | null } {
  const words = EX_WORKS.exec(q.incoterm ?? '')
  if (words) {
    const rest = (q.incoterm ?? '')
      .slice(words.index + words[0].length)
      .replace(/^[\s,:-]+/, '')
      .trim()
    return { term: 'EXW', place: q.place ?? (rest || null) }
  }
  const m = INCOTERM.exec(q.incoterm ?? '')
  if (!m) return { term: null, place: q.place }
  const term = m[1]!.toUpperCase() === 'CNF' ? 'CFR' : m[1]!.toUpperCase()
  const rest = (q.incoterm ?? '')
    .slice(m.index + m[0].length)
    .replace(/^[\s,:-]+/, '')
    .trim()
  return { term, place: q.place ?? (rest || null) }
}

export function buildCapture(
  out: CaptureOutput,
  args: {
    source: SpanSource | null
    sourceIndex: number
    anchor: Date
    supplierCountry: string | null
    units: UomTable
  }
): CapturedQuote[] {
  return out.quotes.map((q) => {
    const spans: SourceSpanDraft[] = []
    const addSpan = (
      field: string,
      e: { quote: string; page: number | null; sheet: string | null; cellRef: string | null }
    ) => {
      if (!args.source) return undefined
      const d = resolveSpan(args.source, {
        field,
        quote: e.quote,
        page: e.page,
        sheet: e.sheet,
        cellRef: e.cellRef,
      })
      spans.push(d)
      return spans.length - 1
    }
    const headerSpanIdx: Partial<Record<HeaderField, number>> = {}
    for (const e of q.evidence) {
      if (headerSpanIdx[e.field] !== undefined) continue
      const i = addSpan(`h:${e.field}`, e)
      if (i !== undefined) headerSpanIdx[e.field] = i
    }
    const found = (i: number | undefined) => i !== undefined && spans[i]!.resolved !== 'unresolved'

    const convention = detectDecimalConvention(numbersOf(q))
    const cur = readCurrency(found(headerSpanIdx.currency) ? q.currencyPrinted : null, {
      supplierCountry: args.supplierCountry,
    })
    const currency = cur.currency
    const hints: ExceptionHint[] = []
    if (!currency)
      hints.push({
        kind: 'currency_unclear',
        line: null,
        details: { printed: q.currencyPrinted, note: 'note' in cur ? cur.note : null },
      })

    const lines: CapturedLine[] = q.lines.map((l, li) => {
      const spanIdx: Partial<Record<LineField, number>> = {}
      for (const e of l.evidence) {
        if (spanIdx[e.field] !== undefined) continue
        const i = addSpan(`l:${li}:${e.field}`, e)
        if (i !== undefined) spanIdx[e.field] = i
      }
      const qtyParsed = parseQuantity(l.qtyPrinted, convention)
      const qty =
        qtyParsed.value !== null ? parsePrintedDecimal(String(qtyParsed.value), 'dot') : null
      const unitReading = parsePrintedDecimal(l.unitPricePrinted, convention)
      const total = parsePrintedDecimal(l.lineTotalPrinted, convention)
      const basisQty = parsePrintedDecimal(l.perQty, convention)
      const uom = normaliseUom(l.uomPrinted ?? qtyParsed.unitText, args.units)
      const lead = parseLeadTime(l.leadTimePrinted ?? l.stockPrinted)
      const stockOnly = parseLeadTime(l.stockPrinted)
      const doubtFields = l.doubts.map((d) => d.field)
      const identity = (['partNo', 'description'] as const)
        .map((f) => stateOf(spanIdx[f] !== undefined ? spans[spanIdx[f]!] : undefined))
        .sort((a, b) => rank(a) - rank(b))[0]!
      const kind =
        l.lineState === 'regret' || l.lineState === 'to_follow'
          ? l.lineState
          : l.lineState === 'alternative'
            ? 'alternative'
            : 'quoted'
      const conf = quoteLineConfidence({
        kind,
        identity,
        hasPartNo: !!l.printedPartNo,
        qty: {
          span: l.qtyPrinted
            ? stateOf(spanIdx.qty !== undefined ? spans[spanIdx.qty] : undefined)
            : 'none',
          parsed: qty !== null,
        },
        unitPrice: {
          span: stateOf(spanIdx.unitPrice !== undefined ? spans[spanIdx.unitPrice] : undefined),
          parsed: unitReading !== null,
        },
        currencyKnown: !!currency,
        uomFromHeader: false,
        doubts: doubtFields,
      })
      const priced = kind === 'quoted' || kind === 'alternative'
      if (priced && l.unitPricePrinted && unitReading === null)
        hints.push({
          kind: 'unreadable_value',
          line: li,
          details: { field: 'unitPrice', printed: l.unitPricePrinted, convention },
        })
      const usable = conf.confidence !== 'unsure'
      const basis = toPerPiece({
        value: unitReading ?? '0',
        printed: l.unitPricePrinted ?? '',
        currency,
        basis: l.per,
        basisQty,
      })
      if (priced && unitReading && basis.needsDecision)
        hints.push({
          kind: 'price_basis_conversion',
          line: li,
          details: {
            printed: l.unitPricePrinted,
            basis: l.per,
            basisQty,
            perPiece: basis.perPiece,
            note: basis.conversionNote,
            surcharge: l.conditions.some((c) => /surcharge/i.test(c)),
          },
        })
      const promised = l.promisedPrinted ? parsePrintedDate(l.promisedPrinted, args.anchor) : null
      return {
        position: l.position,
        supplierItemNo: l.supplierItem,
        offeredPartNo: l.printedPartNo,
        offeredMake: l.make,
        description: l.description,
        lineState: l.lineState,
        qtyPrinted: l.qtyPrinted,
        qty: usable || kind === 'regret' || kind === 'to_follow' ? qty : null,
        uomPrinted: l.uomPrinted ?? qtyParsed.unitText,
        uom: uom.code,
        unitPricePrinted: l.unitPricePrinted,
        // A price on another basis (per set, per 100) waits for a person (price_basis_conversion): the printed value
        // and the conversion are on the exception; the unit price is written only by the choice on board 143.
        unitPrice: priced && usable && !basis.needsDecision ? unitReading : null,
        unitPriceReading: unitReading,
        priceBasis: l.per,
        basisQty,
        perPiece: priced && usable && unitReading && !basis.needsDecision ? basis.perPiece : null,
        conversionNote: unitReading ? basis.conversionNote : null,
        lineTotalPrinted: l.lineTotalPrinted,
        lineTotal: usable ? total : null,
        leadTimeText: l.leadTimePrinted ?? l.stockPrinted,
        leadTimeDays: lead.days,
        stock: stockOnly.stock !== 'unknown' ? stockOnly.stock : lead.stock,
        weightKg: parseWeightKg(l.weightPrinted, convention),
        volumeM3: parseVolumeM3(l.volumePrinted, convention),
        hsCode: parseHsCode(l.hsPrinted),
        conditions: l.conditions,
        promisedBy: promised && !promised.ambiguous ? promised.date : null,
        mapsTo: l.mapsTo,
        spanIdx,
        confidence: conf.confidence,
        reasons: conf.reasons,
        doubts: l.doubts,
        unreadable: priced && !usable,
      }
    })

    const totalReading = parsePrintedDecimal(q.totalPrinted, convention)
    const totals = checkTotals(
      lines
        .filter((l) => l.lineState === 'quoted' || l.lineState === 'alternative')
        .map((l) => ({
          qty: l.qty,
          unitPrice: l.unitPriceReading,
          lineTotal: parsePrintedDecimal(l.lineTotalPrinted, convention),
        })),
      totalReading
    )
    if (totals.totalsMatch === false)
      hints.push({
        kind: 'total_mismatch',
        line: null,
        details: {
          printedTotal: q.totalPrinted,
          sum: totals.sum,
          difference: totals.difference,
          lines: totals.lineMismatches,
        },
      })

    const validity = parseValidity(q.validityPrinted, args.anchor)
    const date = q.date ? parsePrintedDate(q.date, args.anchor) : null
    const inc = incotermOf(q)
    return {
      sourceIndex: args.sourceIndex,
      supplierQuoteNo: q.supplierQuoteNo,
      quoteDate: date && !date.ambiguous ? date.date : null,
      currencyPrinted: q.currencyPrinted,
      currency,
      currencyNote: 'note' in cur ? cur.note : null,
      incoterm: inc.term,
      incotermPlace: inc.place,
      validityPrinted: q.validityPrinted,
      validityDays: validity.days,
      validUntil: validity.until,
      payment: q.payment,
      origin: q.origin,
      certification: q.certification,
      packingText: q.packing,
      packingIncluded: includedFlag(q.packing),
      freightText: q.freight,
      freightIncluded: includedFlag(q.freight),
      moqText: q.moq,
      totalPrinted: q.totalPrinted,
      total: totalReading,
      totalsMatch: totals.totalsMatch,
      state: q.state,
      convention,
      headerSpanIdx,
      lines,
      hints,
      doubts: [],
      spans,
    }
  })
}

function rank(s: SpanState): number {
  return { exact: 0, fuzzy: 1, page_only: 2, unresolved: 3, none: 4 }[s]
}
