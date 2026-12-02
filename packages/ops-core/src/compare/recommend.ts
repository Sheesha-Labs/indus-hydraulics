import { compare, formatDecimal, type DecimalString } from '../money/decimal'
import { dearerPct, isQuoteCell, type CompareRow, type QuoteCell } from './matrix'

/**
 * #18 Recommend sources (S16-T04, ADR-08): code ranks the candidates and computes every figure; the model only
 * chooses among the candidates and writes a short reason that cites figures through {{key}} placeholders and
 * suppliers through {{S1}}-style keys. Code fills both; a reason with a stray digit, an unknown key or a pick
 * outside the candidates is refused and the deterministic reason stands in.
 */
export type MachineReason =
  | 'lowest_landed'
  | 'meets_deadline'
  | 'misses_deadline'
  | 'single_quote'
  | 'alternative_needs_deviation'
  | 'validity_short'
  | 'lesson'

export type RecommendFlag = 'deadline_risk' | 'single_quote' | 'lesson' | 'alternative' | 'validity'

export interface Candidate {
  /** "S1": the supplier's key for this run. */
  key: string
  supplierId: string
  quoteLineId: string
  reasons: MachineReason[]
}

export interface RankedLine {
  lineId: string
  no: number
  candidates: Candidate[]
  /** key → filled text, e.g. "landed:3:S1" → "AED 4,912". */
  figures: Record<string, string>
  deterministic: { pick: string; reason: string; flags: RecommendFlag[] }
}

const aed = (v: DecimalString) => `AED ${formatDecimal(v, 0).digits}`

/**
 * Candidates in the order the Assistant would choose them: quotes that meet the deadline, cheapest first, then the
 * late ones, cheapest first. Blocked suppliers are never candidates.
 */
export function rankCandidates(
  row: CompareRow,
  keyOf: ReadonlyMap<string, string>,
  opts: { deadlineLabel: string | null; lessonSuppliers?: ReadonlySet<string> }
): RankedLine | null {
  const quotes = Object.entries(row.cells)
    .filter(([, c]) => isQuoteCell(c) && c.landedUnitAed && !c.chips.includes('blocked'))
    .map(([s, c]) => ({ s, c: c as QuoteCell }))
  if (!quotes.length) return null
  const byCost = (a: { c: QuoteCell }, b: { c: QuoteCell }) =>
    compare(a.c.landedUnitAed!, b.c.landedUnitAed!)
  const ordered = [
    ...quotes.filter((q) => q.c.meetsDeadline).sort(byCost),
    ...quotes.filter((q) => !q.c.meetsDeadline).sort(byCost),
  ]
  const cheapest = [...quotes].sort(byCost)[0]!
  const n = row.line.no
  const figures: Record<string, string> = {}
  if (opts.deadlineLabel) figures.deadline = opts.deadlineLabel
  const candidates: Candidate[] = ordered.map(({ s, c }) => {
    const k = keyOf.get(s)!
    figures[`landed:${n}:${k}`] = aed(c.landedUnitAed!)
    if (c.leadWeeks != null) figures[`lead:${n}:${k}`] = `${c.leadWeeks} wk`
    if (s !== cheapest.s)
      figures[`dearer_pct:${n}:${k}`] = `${dearerPct(c.landedUnitAed!, cheapest.c.landedUnitAed!)}%`
    const reasons: MachineReason[] = []
    if (s === cheapest.s) reasons.push('lowest_landed')
    reasons.push(c.meetsDeadline ? 'meets_deadline' : 'misses_deadline')
    if (quotes.length === 1) reasons.push('single_quote')
    if (c.chips.includes('alternative')) reasons.push('alternative_needs_deviation')
    if (c.chips.includes('validity_short')) reasons.push('validity_short')
    if (opts.lessonSuppliers?.has(s)) reasons.push('lesson')
    return { key: k, supplierId: s, quoteLineId: c.quoteLineId, reasons }
  })
  const pick = candidates[0]!
  return {
    lineId: row.line.id,
    no: n,
    candidates,
    figures,
    deterministic: {
      pick: pick.key,
      reason: deterministicReason(n, candidates, opts.deadlineLabel != null),
      flags: flagsFor(pick, quotes.length),
    },
  }
}

export function flagsFor(pick: Candidate, quoteCount: number): RecommendFlag[] {
  const f: RecommendFlag[] = []
  if (pick.reasons.includes('misses_deadline')) f.push('deadline_risk')
  if (quoteCount === 1) f.push('single_quote')
  if (pick.reasons.includes('lesson')) f.push('lesson')
  if (pick.reasons.includes('alternative_needs_deviation')) f.push('alternative')
  if (pick.reasons.includes('validity_short')) f.push('validity')
  return f
}

/** "lowest landed, {{lead:1:S1}} meets {{deadline}} · {{S2}} {{dearer_pct:1:S2}} dearer" (the board's shape). */
export function deterministicReason(
  no: number,
  c: readonly Candidate[],
  hasDeadline: boolean
): string {
  const pick = c[0]!
  if (c.length === 1) return 'only quote'
  const cheaper = c.find((x) => x !== pick && x.reasons.includes('lowest_landed'))
  if (cheaper && cheaper.reasons.includes('misses_deadline') && hasDeadline)
    return `{{${cheaper.key}}} cheaper but {{lead:${no}:${cheaper.key}}} misses {{deadline}}`
  const parts: string[] = []
  if (pick.reasons.includes('lowest_landed'))
    parts.push(
      hasDeadline && pick.reasons.includes('meets_deadline')
        ? `lowest landed, {{lead:${no}:${pick.key}}} meets {{deadline}}`
        : 'lowest landed'
    )
  else parts.push(hasDeadline ? 'meets {{deadline}}' : 'best of the quotes')
  const next = c.find((x) => x !== pick)
  if (next && pick.reasons.includes('lowest_landed'))
    parts.push(`{{${next.key}}} {{dearer_pct:${no}:${next.key}}} dearer`)
  return parts.join(' · ')
}

const KEY = /\{\{([A-Za-z0-9_:]+)\}\}/g

/** null when the reason is usable: only known placeholders, no digit outside them, short enough. */
export function reasonProblem(
  text: string,
  allowed: ReadonlySet<string>,
  maxLength = 140
): string | null {
  if (!text.trim()) return 'is empty'
  if (text.length > maxLength) return `is longer than ${maxLength} characters`
  for (const m of text.matchAll(KEY))
    if (!allowed.has(m[1]!)) return `uses an unknown placeholder {{${m[1]}}}`
  if (/[{}]/.test(text.replace(KEY, ''))) return 'has a broken placeholder'
  if (/\d/.test(text.replace(KEY, ''))) return 'writes a number itself'
  return null
}

/** Fills figures and supplier keys; supplier names only re-enter here, on our side. */
export function fillReason(
  text: string,
  figures: Readonly<Record<string, string>>,
  names: ReadonlyMap<string, string>
): string {
  return text.replace(KEY, (_, k: string) => figures[k] ?? names.get(k) ?? '')
}

/** The keys a line's reason may use: its figures and the suppliers that quoted it. */
export function allowedKeys(line: RankedLine): Set<string> {
  return new Set([...Object.keys(line.figures), ...line.candidates.map((c) => c.key)])
}
