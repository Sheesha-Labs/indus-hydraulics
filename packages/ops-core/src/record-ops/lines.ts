import { descriptionSimilarity } from '../intake/similarity'

/**
 * Lines when records join (S31-T04, board 210). Pure.
 *
 * dedupeLines: a merged enquiry's line that repeats a survivor line (same part key, quantity and unit) is kept
 * once; the same part with another quantity is kept and flagged.
 * remapQuoteLines: a captured quote's lines find their new enquiry line by part key, else by description
 * similarity; below 0.8 the line needs a person's choice before the move applies.
 */
export interface LineLike {
  id: string
  no: number
  partKey: string | null
  description: string
  qty: string
  uom: string
}

export interface DedupeResult {
  kept: LineLike[]
  dropped: Array<{ line: LineLike; duplicateOf: LineLike }>
  flagged: Array<{ line: LineLike; sameAs: LineLike }>
}

const sameQty = (a: string, b: string) => Number(a) === Number(b)

export function dedupeLines(
  survivor: readonly LineLike[],
  merged: readonly LineLike[]
): DedupeResult {
  const out: DedupeResult = { kept: [], dropped: [], flagged: [] }
  for (const l of merged) {
    const match = l.partKey ? survivor.find((s) => s.partKey === l.partKey) : undefined
    if (match && sameQty(match.qty, l.qty) && match.uom.toLowerCase() === l.uom.toLowerCase())
      out.dropped.push({ line: l, duplicateOf: match })
    else {
      out.kept.push(l)
      if (match) out.flagged.push({ line: l, sameAs: match })
    }
  }
  return out
}

export interface QuoteLineLike {
  id: string
  partKey: string | null
  description: string
}

export interface Remap {
  quoteLineId: string
  targetLineId: string | null
  confidence: number
}

export const REMAP_SURE = 0.8

export function remapQuoteLines(
  quoteLines: readonly QuoteLineLike[],
  target: readonly LineLike[]
): Remap[] {
  return quoteLines.map((q) => {
    const byPart = q.partKey ? target.find((t) => t.partKey === q.partKey) : undefined
    if (byPart) return { quoteLineId: q.id, targetLineId: byPart.id, confidence: 1 }
    let best: { id: string; score: number } | null = null
    for (const t of target) {
      const score = descriptionSimilarity(q.description, t.description)
      if (!best || score > best.score) best = { id: t.id, score }
    }
    return best && best.score >= REMAP_SURE
      ? { quoteLineId: q.id, targetLineId: best.id, confidence: Number(best.score.toFixed(2)) }
      : {
          quoteLineId: q.id,
          targetLineId: null,
          confidence: best ? Number(best.score.toFixed(2)) : 0,
        }
  })
}

/** "1–3, 11": line numbers as ranges. */
export function lineRanges(nos: readonly number[]): string {
  const s = [...new Set(nos)].sort((a, b) => a - b)
  const parts: string[] = []
  for (let i = 0; i < s.length; i++) {
    const start = s[i]!
    while (i + 1 < s.length && s[i + 1] === s[i]! + 1) i++
    parts.push(start === s[i] ? String(start) : `${start}–${s[i]}`)
  }
  return parts.join(', ')
}
