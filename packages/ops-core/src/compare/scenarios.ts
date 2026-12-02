import {
  add,
  compare,
  div,
  mul,
  round,
  sub,
  toDecimalString,
  type DecimalString,
} from '../money/decimal'
import { isQuoteCell, type CompareMatrix, type CompareRow, type QuoteCell } from './matrix'

/**
 * Scenario cards on Compare (S16-T02, board 148): a starting pick per line. Lowest landed, Fewest suppliers (greedy
 * set cover over the lines that have quotes, ties by total landed), Fastest (shortest lead, ties by landed) and the
 * Assistant's pick: per line the cheapest quote that meets the deadline, else the cheapest (the line is flagged).
 * "Complete" is a property of every card: each line with a quote is picked and meets the deadline.
 */
export const SCENARIOS = ['lowest_landed', 'fewest_suppliers', 'fastest', 'assistant_pick'] as const
export type ScenarioKey = (typeof SCENARIOS)[number]

/** enquiryLineId → supplierId. */
export type Picks = Record<string, string>

export interface ScenarioEval {
  totalAed: DecimalString
  /** Suppliers used. */
  suppliers: number
  linesMissingDeadline: number
  complete: boolean
  /** Longest lead in weeks across the picks (the card's "All by …"). */
  maxLeadWeeks: number | null
}

export interface Scenario extends ScenarioEval {
  key: ScenarioKey
  picks: Picks
  /** Against Lowest landed, 1 dp; "0.0" for Lowest itself. */
  deltaPct: DecimalString
  /** Assistant's pick: lines where nothing meets the deadline. */
  flaggedLines: string[]
}

const quotes = (r: CompareRow) =>
  Object.entries(r.cells).flatMap(([s, c]) =>
    isQuoteCell(c) && c.landedLineAed && !c.chips.includes('blocked') ? [{ s, c }] : []
  )

const byCost = (a: { c: QuoteCell }, b: { c: QuoteCell }) =>
  compare(a.c.landedLineAed!, b.c.landedLineAed!) || (a.c.leadWeeks ?? 999) - (b.c.leadWeeks ?? 999)

function lowest(m: CompareMatrix): Picks {
  const p: Picks = {}
  for (const r of m.rows) {
    const q = quotes(r).sort(byCost)[0]
    if (q) p[r.line.id] = q.s
  }
  return p
}

function fastest(m: CompareMatrix): Picks {
  const p: Picks = {}
  for (const r of m.rows) {
    const q = quotes(r).sort(
      (a, b) =>
        (a.c.leadWeeks ?? 999) - (b.c.leadWeeks ?? 999) ||
        compare(a.c.landedLineAed!, b.c.landedLineAed!)
    )[0]
    if (q) p[r.line.id] = q.s
  }
  return p
}

function fewest(m: CompareMatrix): Picks {
  const rows = m.rows.filter((r) => quotes(r).length)
  const left = new Set(rows.map((r) => r.line.id))
  const chosen: string[] = []
  const covers = (s: string) =>
    rows.filter((r) => left.has(r.line.id) && quotes(r).some((q) => q.s === s))
  const cost = (s: string) =>
    covers(s).reduce((t, r) => add(t, quotes(r).find((q) => q.s === s)!.c.landedLineAed!), 0n)
  while (left.size) {
    const best = m.suppliers
      .map((s) => s.id)
      .filter((s) => !chosen.includes(s) && covers(s).length)
      .sort((a, b) => covers(b).length - covers(a).length || compare(cost(a), cost(b)))[0]
    if (!best) break
    chosen.push(best)
    for (const r of covers(best)) left.delete(r.line.id)
  }
  const p: Picks = {}
  for (const r of rows) {
    const q = quotes(r)
      .filter((x) => chosen.includes(x.s))
      .sort(byCost)[0]
    if (q) p[r.line.id] = q.s
  }
  return p
}

function assistantPick(m: CompareMatrix): { picks: Picks; flagged: string[] } {
  const p: Picks = {}
  const flagged: string[] = []
  for (const r of m.rows) {
    const qs = quotes(r).sort(byCost)
    const ok = qs.filter((q) => q.c.meetsDeadline)
    const q = ok[0] ?? qs[0]
    if (!q) continue
    if (!ok.length) flagged.push(r.line.id)
    p[r.line.id] = q.s
  }
  return { picks: p, flagged }
}

export function evaluateScenario(m: CompareMatrix, picks: Picks): ScenarioEval {
  let total = 0n
  let missing = 0
  let maxLead: number | null = null
  let complete = true
  for (const r of m.rows) {
    const has = quotes(r).length > 0
    const s = picks[r.line.id]
    const c = s ? r.cells[s] : undefined
    if (!isQuoteCell(c) || !c.landedLineAed) {
      if (has) complete = false
      continue
    }
    total = add(total, c.landedLineAed)
    if (!c.meetsDeadline) {
      missing++
      complete = false
    }
    if (c.leadWeeks != null) maxLead = Math.max(maxLead ?? 0, c.leadWeeks)
  }
  return {
    totalAed: toDecimalString(round(total, 2), 2),
    suppliers: new Set(Object.values(picks)).size,
    linesMissingDeadline: missing,
    complete,
    maxLeadWeeks: maxLead,
  }
}

export function scenarios(m: CompareMatrix): Scenario[] {
  const a = assistantPick(m)
  const sets: Record<ScenarioKey, Picks> = {
    lowest_landed: lowest(m),
    fewest_suppliers: fewest(m),
    fastest: fastest(m),
    assistant_pick: a.picks,
  }
  const base = evaluateScenario(m, sets.lowest_landed).totalAed
  return SCENARIOS.map((key) => {
    const e = evaluateScenario(m, sets[key])
    return {
      key,
      picks: sets[key],
      ...e,
      deltaPct:
        compare(base, '0') === 0
          ? '0.0'
          : toDecimalString(round(div(mul(sub(e.totalAed, base), '100'), base), 1), 1),
      flaggedLines: key === 'assistant_pick' ? a.flagged : [],
    }
  })
}

/**
 * Applying a scenario keeps every person's override unless asked to replace them: returns the picks to write
 * (lines whose current pick differs), never touching a line a person picked when `keepOverrides` is set.
 */
export function scenarioChanges(
  target: Picks,
  current: Record<string, { supplierId: string; byPerson: boolean }>,
  keepOverrides: boolean
): Picks {
  const out: Picks = {}
  for (const [line, s] of Object.entries(target)) {
    const c = current[line]
    if (c && keepOverrides && c.byPerson) continue
    if (c?.supplierId === s) continue
    out[line] = s
  }
  return out
}
