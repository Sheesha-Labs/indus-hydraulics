import { compare, mul, sub, toDecimalString, type DecimalString } from '../money/decimal'
import { partNoNorm } from '../parts/normalise'
import type { QuoteConfidence } from './confidence'
import {
  certificationBelow,
  compareParts,
  makesDiffer,
  type PartComparison,
} from './part-lookalike'

/**
 * Captured lines → enquiry lines (S15-T01b, 08 §3). In order: (1) the internal reference or RFQ line number the
 * supplier echoed; (2) the normalised part number (aliases too), where an alternative make or suffix is never
 * exact; (3) description similarity within the trade group; (4) the model's mapsTo, Likely at most and only when
 * (2) does not contradict it. No mapping without evidence. Exception hints come out for the board 143 cards.
 */
export type MappingMethod = 'internal_ref' | 'part_no' | 'description' | 'model' | 'manual'
export type QuoteLineKind =
  'exact' | 'alternative' | 'conditional' | 'partial' | 'regret' | 'to_follow'

export type MappingHintKind =
  | 'quantity_differs'
  | 'moq'
  | 'make_differs'
  | 'certification_below'
  | 'mapping_unsure'
  | 'unmatched_line'
  | 'kit_covers_lines'
  | 'uom_conversion'

export interface MappingHint {
  kind: MappingHintKind
  details: Record<string, unknown>
}

export interface RfqLineRef {
  enquiryLineId: string
  position: number
  internalRef: string | null
  partNo: string | null
  make: string | null
  description: string
  qty: DecimalString
  uom: string
  certification: string | null
}

export interface CapturedLineForMapping {
  supplierItemNo: string | null
  offeredPartNo: string | null
  offeredMake: string | null
  description: string | null
  lineState: 'quoted' | 'regret' | 'to_follow' | 'alternative'
  qty: DecimalString | null
  uom: string | null
  priceBasis: string
  basisQty: DecimalString | null
  unitPriceReading: DecimalString | null
  conditions: readonly string[]
  mapsTo: { kind: 'internal_ref' | 'line_no' | 'part_no'; value: string } | null
}

export interface LineMapping {
  enquiryLineId: string | null
  method: MappingMethod | null
  confidence: QuoteConfidence
  kind: QuoteLineKind
  isAlternativeMake: boolean
  comparison: PartComparison | null
  conditionLineIds: string[]
  hints: MappingHint[]
}

/** Token trigram similarity (Jaccard) of two descriptions, 0–1. */
export function quoteDescriptionSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const t = ` ${s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()} `
    const out = new Set<string>()
    for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3))
    return out
  }
  const x = grams(a)
  const y = grams(b)
  if (!x.size || !y.size) return 0
  let inter = 0
  for (const g of x) if (y.has(g)) inter++
  return inter / (x.size + y.size - inter)
}

export const DESCRIPTION_MATCH = 0.75

const MOQ_RE = /\b(moq|minimum (order )?(qty|quantity)|min\.? order)\b/i
const LINE_REF_RE = /\b(?:item|line|pos(?:ition)?\.?|sl\.?\s*no\.?)\s*#?\s*(\d{1,3})\b/gi
const TOGETHER_RE = /\b(only if|together with|with (item|line)|combined|in combination)\b/i

function byPart(
  line: CapturedLineForMapping,
  rfq: readonly RfqLineRef[],
  aliases: ReadonlyMap<string, string>
) {
  const out: Array<{ r: RfqLineRef; cmp: PartComparison }> = []
  for (const r of rfq) {
    const cmp = compareParts(
      { partNo: r.partNo, make: r.make },
      { partNo: line.offeredPartNo, make: line.offeredMake }
    )
    if (cmp !== 'different') out.push({ r, cmp })
  }
  const alias = aliases.get(partNoNorm(line.offeredPartNo))
  const viaAlias = alias ? rfq.find((r) => r.enquiryLineId === alias) : undefined
  if (viaAlias && !out.some((x) => x.r === viaAlias)) out.push({ r: viaAlias, cmp: 'same' })
  const rank: Record<PartComparison, number> = {
    same: 0,
    same_designation_other_make: 1,
    suffix_variant: 2,
    lookalike_digit: 3,
    different: 4,
  }
  return out.sort((a, b) => rank[a.cmp] - rank[b.cmp])
}

function echoed(line: CapturedLineForMapping, rfq: readonly RfqLineRef[]): RfqLineRef | null {
  const m = line.mapsTo
  if (m?.kind === 'internal_ref') {
    const hit = rfq.find((r) => r.internalRef && r.internalRef === m.value.trim())
    if (hit) return hit
  }
  // An internal reference printed in the supplier's own item column or description.
  const text = `${line.supplierItemNo ?? ''} ${line.description ?? ''}`
  const inText = rfq.find((r) => r.internalRef && text.includes(r.internalRef))
  if (inText) return inText
  if (m?.kind === 'line_no') {
    const n = Number(m.value.replace(/\D/g, ''))
    return rfq.find((r) => r.position === n) ?? null
  }
  return null
}

export function mapQuoteLine(
  line: CapturedLineForMapping,
  ctx: {
    rfqLines: readonly RfqLineRef[]
    /** Other lines of the same trade group (description matching only). */
    groupLines?: readonly RfqLineRef[]
    aliases?: ReadonlyMap<string, string>
    certificationOffered?: string | null
  }
): LineMapping {
  const hints: MappingHint[] = []
  const parts = line.offeredPartNo ? byPart(line, ctx.rfqLines, ctx.aliases ?? new Map()) : []
  const best = parts[0]
  const echo = echoed(line, ctx.rfqLines)

  let target: RfqLineRef | null = null
  let method: MappingMethod | null = null
  let confidence: QuoteConfidence = 'unsure'
  let comparison: PartComparison | null = best?.cmp ?? null

  const echoOwn = echo ? parts.find((p) => p.r === echo) : undefined
  if (echo && echoOwn?.cmp === 'lookalike_digit') {
    // The supplier names our line, but the part is one character off (30222 for 32222): a person decides.
    comparison = 'lookalike_digit'
    hints.push({
      kind: 'unmatched_line',
      details: {
        offered: line.offeredPartNo,
        asked: echo.partNo,
        enquiryLineId: echo.enquiryLineId,
        position: echo.position,
      },
    })
  } else if (echo) {
    target = echo
    method = 'internal_ref'
    const own = echoOwn
    comparison = own?.cmp ?? (line.offeredPartNo && echo.partNo ? 'different' : null)
    confidence = own?.cmp === 'same' || !line.offeredPartNo || !echo.partNo ? 'sure' : 'likely'
    if (comparison === 'different') {
      hints.push({
        kind: 'mapping_unsure',
        details: { candidates: [echo.enquiryLineId], reason: 'reference_but_other_part' },
      })
      confidence = 'unsure'
    }
    if (best && best.cmp === 'same' && best.r !== echo) {
      hints.push({
        kind: 'mapping_unsure',
        details: {
          candidates: [echo.enquiryLineId, best.r.enquiryLineId],
          reason: 'reference_and_part_disagree',
        },
      })
      confidence = 'unsure'
    }
  } else if (best && best.cmp !== 'lookalike_digit') {
    target = best.r
    method = 'part_no'
    confidence = best.cmp === 'same' ? 'sure' : 'likely'
    const ties = parts.filter((p) => p.cmp === best.cmp && p.r !== best.r)
    if (ties.length) {
      hints.push({
        kind: 'mapping_unsure',
        details: {
          candidates: [best.r, ...ties.map((t) => t.r)].map((r) => r.enquiryLineId),
          reason: 'several_lines',
        },
      })
      confidence = 'unsure'
    }
  } else if (best?.cmp === 'lookalike_digit') {
    hints.push({
      kind: 'unmatched_line',
      details: {
        offered: line.offeredPartNo,
        asked: best.r.partNo,
        enquiryLineId: best.r.enquiryLineId,
        position: best.r.position,
      },
    })
  } else if (line.description) {
    const pool = [...ctx.rfqLines, ...(ctx.groupLines ?? [])]
    const scored = pool
      .map((r) => ({ r, s: quoteDescriptionSimilarity(line.description!, r.description) }))
      .filter((x) => x.s >= DESCRIPTION_MATCH)
      .sort((a, b) => b.s - a.s)
    if (scored[0]) {
      target = scored[0].r
      method = 'description'
      confidence = 'likely'
      if (scored[1] && scored[0].s - scored[1].s < 0.05) {
        hints.push({
          kind: 'mapping_unsure',
          details: {
            candidates: [scored[0].r.enquiryLineId, scored[1].r.enquiryLineId],
            reason: 'similar_descriptions',
          },
        })
        confidence = 'unsure'
      }
    }
  }
  if (!target && line.mapsTo?.kind === 'part_no') {
    const m = ctx.rfqLines.find((r) => partNoNorm(r.partNo) === partNoNorm(line.mapsTo!.value))
    if (m && (!best || best.r === m)) {
      target = m
      method = 'model'
      confidence = 'likely'
    }
  }
  if (!target && !hints.some((h) => h.kind === 'unmatched_line') && line.lineState !== 'regret')
    hints.push({ kind: 'mapping_unsure', details: { candidates: [], reason: 'no_evidence' } })

  // Kind and the remaining hints.
  const otherMake =
    comparison === 'same_designation_other_make' ||
    (!!target && makesDiffer(target.make, line.offeredMake))
  const suffix = comparison === 'suffix_variant'
  let kind: QuoteLineKind =
    line.lineState === 'regret'
      ? 'regret'
      : line.lineState === 'to_follow'
        ? 'to_follow'
        : line.lineState === 'alternative' || otherMake || suffix
          ? 'alternative'
          : 'exact'
  if (otherMake && target)
    hints.push({
      kind: 'make_differs',
      details: { asked: target.make, offered: line.offeredMake, partNo: line.offeredPartNo },
    })
  if (suffix && target)
    hints.push({
      kind: 'make_differs',
      details: { asked: target.partNo, offered: line.offeredPartNo, deviation: 'suffix' },
    })

  const conditionLineIds: string[] = []
  for (const c of line.conditions) {
    if (!TOGETHER_RE.test(c)) continue
    for (const m of c.matchAll(LINE_REF_RE)) {
      const r = ctx.rfqLines.find((x) => x.position === Number(m[1]))
      if (r && r !== target && !conditionLineIds.includes(r.enquiryLineId))
        conditionLineIds.push(r.enquiryLineId)
    }
  }
  if (conditionLineIds.length && kind === 'exact') kind = 'conditional'

  if (
    target &&
    line.qty &&
    (kind === 'exact' || kind === 'alternative' || kind === 'conditional')
  ) {
    const c = compare(line.qty, target.qty)
    const moqText = line.conditions.find((x) => MOQ_RE.test(x))
    if (c !== 0) {
      if (moqText || c > 0) {
        const extra =
          c > 0 && line.unitPriceReading
            ? toDecimalString(mul(line.unitPriceReading, sub(line.qty, target.qty)), 2)
            : null
        hints.push({
          kind: moqText ? 'moq' : 'quantity_differs',
          details: {
            asked: target.qty,
            offered: line.qty,
            moqText: moqText ?? null,
            extraCost: extra,
          },
        })
      } else {
        kind = 'partial'
        hints.push({ kind: 'quantity_differs', details: { asked: target.qty, offered: line.qty } })
      }
    }
  }
  if (
    target &&
    (line.priceBasis === 'reel' || line.priceBasis === 'metre') &&
    uomFamily(target.uom) !== line.priceBasis
  )
    hints.push({
      kind: 'uom_conversion',
      details: {
        asked: target.uom,
        basis: line.priceBasis,
        basisQty: line.basisQty,
        printed: line.unitPriceReading,
      },
    })
  if (
    target &&
    ctx.certificationOffered &&
    certificationBelow(target.certification, ctx.certificationOffered)
  )
    hints.push({
      kind: 'certification_below',
      details: { asked: target.certification, offered: ctx.certificationOffered },
    })

  return {
    enquiryLineId: target?.enquiryLineId ?? null,
    method,
    confidence: target ? confidence : 'unsure',
    kind,
    isAlternativeMake: otherMake,
    comparison,
    conditionLineIds,
    hints,
  }
}

function uomFamily(uom: string): string {
  const u = uom.toUpperCase()
  if (['M', 'MTR', 'MTRS', 'METRE', 'METER', 'LM'].includes(u)) return 'metre'
  if (['REEL', 'RL', 'COIL', 'ROLL'].includes(u)) return 'reel'
  return u.toLowerCase()
}

/**
 * Kit hints across a quote: a captured line whose text names two RFQ lines' part numbers (or two internal refs)
 * covers them as a set ("cannot be awarded apart").
 */
export function kitCovers(
  line: Pick<CapturedLineForMapping, 'offeredPartNo' | 'description' | 'supplierItemNo'>,
  rfq: readonly RfqLineRef[]
): string[] {
  const text = `${line.supplierItemNo ?? ''} ${line.offeredPartNo ?? ''} ${line.description ?? ''}`
  const norm = partNoNorm(text)
  const hits = rfq.filter(
    (r) =>
      (r.internalRef && text.includes(r.internalRef)) ||
      (partNoNorm(r.partNo).length >= 4 && norm.includes(partNoNorm(r.partNo)))
  )
  return hits.length >= 2 ? hits.map((r) => r.enquiryLineId) : []
}

/** Maps every captured line of a quote; a line covering two RFQ lines gets a kit hint instead of a single target. */
export function mapQuoteLines(
  lines: readonly CapturedLineForMapping[],
  ctx: Parameters<typeof mapQuoteLine>[1]
): LineMapping[] {
  return lines.map((l) => {
    const kit = kitCovers(l, ctx.rfqLines)
    if (kit.length)
      return {
        enquiryLineId: kit[0]!,
        method: 'part_no',
        confidence: 'unsure',
        kind: 'conditional',
        isAlternativeMake: false,
        comparison: null,
        conditionLineIds: kit.slice(1),
        hints: [{ kind: 'kit_covers_lines', details: { enquiryLineIds: kit } }],
      }
    return mapQuoteLine(l, ctx)
  })
}
