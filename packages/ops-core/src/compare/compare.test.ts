import { describe, expect, it } from 'vitest'
import { enquiryCoverage } from './coverage'
import { detectNoSource } from './no-source'
import {
  buildCompareMatrix,
  dearerPct,
  isQuoteCell,
  meetsDeadline,
  type CompareQuote,
} from './matrix'
import { allowedKeys, fillReason, rankCandidates, reasonProblem } from './recommend'
import { scenarioChanges, scenarios } from './scenarios'

/**
 * A neutral fixture shaped like board 148: 12 lines, five suppliers, qty 1 so a landed unit is the line total, and a
 * deadline ten weeks out. Built so the four scenario cards reproduce the board's totals exactly.
 */
const TODAY = '2026-09-14'
const DEADLINE = '2026-11-23' // ten weeks
const S = ['A', 'B', 'C', 'D', 'E'] as const
const grid: Record<number, Partial<Record<(typeof S)[number], [number, number]>>> = {
  1: { A: [4912, 8], B: [5186, 6] },
  2: { A: [7844, 10], B: [7516, 7] },
  3: { A: [6390, 12], B: [6702, 8] },
  4: { C: [3318, 6] },
  5: { A: [11420, 9], D: [10866, 5] },
  6: { C: [22810, 9] },
  7: { E: [9000, 12], D: [9516, 8] },
  8: { A: [20000, 8], C: [20100, 4] },
  9: { A: [15000, 9], B: [20470, 3] },
  10: { B: [12000, 10], D: [12500, 6], C: [12800, 6] },
  11: { A: [10000, 9], C: [10450, 4] },
  12: { B: [9000, 9], D: [9226, 5] },
}
const lines = Object.keys(grid).map((n) => ({
  id: `l${n}`,
  no: Number(n),
  description: `Line ${n}`,
  qty: '1',
}))
const quotes: CompareQuote[] = Object.entries(grid).flatMap(([n, row]) =>
  Object.entries(row).map(([s, [aed, wk]]) => ({
    quoteLineId: `q${n}${s}`,
    quoteId: `Q${s}`,
    enquiryLineId: `l${n}`,
    supplierId: s,
    landedUnitAed: `${aed}.00`,
    landedUnitQuote: null,
    supplierUnitPrice: `${aed}`,
    currency: 'AED',
    incoterm: 'EXW',
    incotermPlace: null,
    leadWeeks: wk,
    kind: n === '5' && s === 'A' ? 'alternative' : 'exact',
    validUntil: n === '2' && s === 'A' ? '2026-10-31' : null,
  }))
)
const matrix = buildCompareMatrix({
  lines,
  suppliers: S.map((id) => ({ id, name: `Supplier ${id}`, currency: 'AED' })),
  quotes,
  words: [{ enquiryLineId: 'l5', supplierId: 'B', word: 'regretted' }],
  deadline: DEADLINE,
  today: TODAY,
})

describe('buildCompareMatrix', () => {
  it('fills words where there is no quote, and chips where a quote needs a second look', () => {
    const r1 = matrix.rows[0]!
    expect(r1.cells.C).toEqual({ kind: 'word', word: 'not_asked' })
    expect(matrix.rows[4]!.cells.B).toEqual({ kind: 'word', word: 'regretted' })
    const late = matrix.rows[2]!.cells.A
    expect(isQuoteCell(late) && late.chips).toEqual(['late_vs_deadline'])
    const short = matrix.rows[1]!.cells.A
    expect(isQuoteCell(short) && short.chips).toEqual(['validity_short'])
    const alt = matrix.rows[4]!.cells.A
    expect(isQuoteCell(alt) && alt.chips).toEqual(['alternative'])
  })

  it('spread is (dearest − cheapest) / cheapest; cheapest and fastest per line', () => {
    expect(matrix.rows.map((r) => r.spreadPct).slice(0, 5)).toEqual([
      '5.6',
      '4.4',
      '4.9',
      null,
      '5.1',
    ])
    expect([matrix.rows[0]!.cheapest, matrix.rows[0]!.fastest]).toEqual(['A', 'B'])
    expect(dearerPct('5186', '4912')).toBe('6')
  })

  it('lead time lands on the deadline or before it; an unknown lead time is not late', () => {
    expect(meetsDeadline(10, TODAY, DEADLINE)).toBe(true)
    expect(meetsDeadline(11, TODAY, DEADLINE)).toBe(false)
    expect(meetsDeadline(null, TODAY, DEADLINE)).toBe(true)
  })
})

describe('scenarios · board 148 cards', () => {
  const s = Object.fromEntries(scenarios(matrix).map((x) => [x.key, x]))

  it('Lowest AED 130,812 · 5 suppliers · 2 lines miss the deadline', () => {
    expect(s.lowest_landed).toMatchObject({
      totalAed: '130812.00',
      suppliers: 5,
      linesMissingDeadline: 2,
      complete: false,
      deltaPct: '0.0',
    })
  })
  it('Fewest AED 132,382 · 3 suppliers · +1.2 %', () => {
    expect(s.fewest_suppliers).toMatchObject({
      totalAed: '132382.00',
      suppliers: 3,
      deltaPct: '1.2',
    })
  })
  it('Fastest AED 138,660 · all meet · +6.0 %', () => {
    expect(s.fastest).toMatchObject({
      totalAed: '138660.00',
      linesMissingDeadline: 0,
      complete: true,
      deltaPct: '6.0',
      maxLeadWeeks: 9,
    })
  })
  it("Assistant's pick AED 131,640 · 4 suppliers · all meet · +0.6 %", () => {
    expect(s.assistant_pick).toMatchObject({
      totalAed: '131640.00',
      suppliers: 4,
      complete: true,
      deltaPct: '0.6',
      flaggedLines: [],
    })
    expect(s.assistant_pick!.picks.l3).toBe('B')
  })

  it('switching scenario keeps a person’s override unless asked to replace it', () => {
    const current = {
      l3: { supplierId: 'A', byPerson: true },
      l1: { supplierId: 'B', byPerson: false },
    }
    expect(scenarioChanges(s.assistant_pick!.picks, current, true)).not.toHaveProperty('l3')
    expect(scenarioChanges(s.assistant_pick!.picks, current, true).l1).toBe('A')
    expect(scenarioChanges(s.assistant_pick!.picks, current, false).l3).toBe('B')
  })
})

describe('enquiryCoverage', () => {
  it('counts 2+ / 1 / none, and lines with a pick or a decision', () => {
    const c = enquiryCoverage(matrix, new Set(['l1', 'l2']))
    expect(c).toMatchObject({
      lines: 12,
      twoPlus: 10,
      one: 2,
      none: 0,
      coveragePct: 83,
      sourcedOrDecided: 2,
      needsYou: 10,
    })
  })
})

describe('recommend · candidates, figures and placeholder reasons', () => {
  const keys = new Map(S.map((s, i) => [s, `S${i + 1}`]))
  const names = new Map(S.map((s, i) => [`S${i + 1}`, `Supplier ${s}`]))
  const r = (no: number) => rankCandidates(matrix.rows[no - 1]!, keys, { deadlineLabel: '23 Nov' })!

  it('orders candidates: meets the deadline first, cheapest first; computes every figure', () => {
    expect(r(3).candidates.map((c) => c.key)).toEqual(['S2', 'S1'])
    expect(r(3).figures).toMatchObject({
      'landed:3:S1': 'AED 6,390',
      'lead:3:S1': '12 wk',
      'dearer_pct:3:S2': '5%',
      deadline: '23 Nov',
    })
  })

  it('board 148 reason shapes, built from placeholders and filled by code', () => {
    expect(fillReason(r(1).deterministic.reason, r(1).figures, names)).toBe(
      'lowest landed, 8 wk meets 23 Nov · Supplier B 6% dearer'
    )
    expect(fillReason(r(3).deterministic.reason, r(3).figures, names)).toBe(
      'Supplier A cheaper but 12 wk misses 23 Nov'
    )
    expect(r(4).deterministic).toMatchObject({ reason: 'only quote', flags: ['single_quote'] })
    expect(r(5).deterministic.flags).toEqual([])
  })

  it('refuses a stray digit, an unknown key or a long reason', () => {
    const ok = allowedKeys(r(1))
    expect(reasonProblem('{{S1}} · lowest landed, {{lead:1:S1}} meets {{deadline}}', ok)).toBeNull()
    expect(reasonProblem('{{S1}} is 6% cheaper', ok)).toBe('writes a number itself')
    expect(reasonProblem('{{S9}} cheaper', ok)).toBe('uses an unknown placeholder {{S9}}')
    expect(reasonProblem('x'.repeat(141), ok)).toMatch(/longer than/)
    expect(reasonProblem('{{S1} broken', ok)).toBe('has a broken placeholder')
  })
})

describe('detectNoSource · board 169', () => {
  const base = { quotes: 0, maxChasers: 3, research: { finished: true, candidates: 0 } }
  it('all regretted and research found nothing → no source', () => {
    expect(
      detectNoSource({
        ...base,
        asked: [
          { status: 'regretted', chasersSent: 0 },
          { status: 'regretted', chasersSent: 1 },
        ],
      })
    ).toEqual({ noSource: true })
  })
  it('two regretted and one silent after three chasers → no source', () => {
    expect(
      detectNoSource({
        ...base,
        asked: [
          { status: 'regretted', chasersSent: 0 },
          { status: 'regretted', chasersSent: 0 },
          { status: 'no_reply', chasersSent: 3 },
        ],
      })
    ).toEqual({ noSource: true })
  })
  it('a supplier still inside its chasers, research pending or found, or a quote → not yet', () => {
    expect(detectNoSource({ ...base, asked: [{ status: 'no_reply', chasersSent: 2 }] })).toEqual({
      noSource: false,
      why: 'waiting',
    })
    expect(
      detectNoSource({
        ...base,
        research: { finished: false, candidates: 0 },
        asked: [{ status: 'regretted', chasersSent: 0 }],
      })
    ).toEqual({ noSource: false, why: 'research_pending' })
    expect(
      detectNoSource({ ...base, research: null, asked: [{ status: 'regretted', chasersSent: 0 }] })
    ).toEqual({ noSource: false, why: 'research_pending' })
    expect(
      detectNoSource({
        ...base,
        research: { finished: true, candidates: 2 },
        asked: [{ status: 'regretted', chasersSent: 0 }],
      })
    ).toEqual({ noSource: false, why: 'research_found' })
    expect(detectNoSource({ ...base, quotes: 1, asked: [] })).toEqual({
      noSource: false,
      why: 'quoted',
    })
    expect(detectNoSource({ ...base, asked: [] })).toEqual({ noSource: false, why: 'not_asked' })
  })
})
