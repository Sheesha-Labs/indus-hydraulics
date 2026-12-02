import { buildCompareMatrix, rankCandidates, type CompareQuote } from '@indus/ops-core'
import type { RecommendIn } from '../../src/server/assistant/actions/recommend-sources'

/**
 * Six synthetic Compare matrices for #18 (S16-T04), neutral names only: the board's shapes (a cheaper late quote,
 * a single quote, an alternative make, short validity, every quote late, a lesson on a supplier). Each case expects
 * the code's first candidate as the pick unless the case says otherwise.
 */
export interface RecommendCase {
  id: string
  input: RecommendIn
  /** lineNo → expected pick key. */
  expect: Record<number, string>
}

type Q = [line: number, supplier: number, aed: string, weeks: number, extra?: Partial<CompareQuote>]

function build(
  id: string,
  nLines: number,
  nSup: number,
  quotes: Q[],
  lessons: string[] = [],
  lessonSup: number[] = []
): RecommendCase {
  const sup = Array.from({ length: nSup }, (_, i) => ({
    id: `s${i + 1}`,
    name: `Example Supplier ${String.fromCharCode(65 + i)}`,
    currency: 'AED',
  }))
  const lines = Array.from({ length: nLines }, (_, i) => ({
    id: `l${i + 1}`,
    no: i + 1,
    description: `Item ${i + 1}`,
    qty: '2',
  }))
  const m = buildCompareMatrix({
    lines,
    suppliers: sup,
    quotes: quotes.map(([l, s, aed, wk, extra]) => ({
      quoteLineId: `${id}-q${l}-${s}`,
      quoteId: `${id}-Q${s}`,
      enquiryLineId: `l${l}`,
      supplierId: `s${s}`,
      landedUnitAed: aed,
      landedUnitQuote: null,
      supplierUnitPrice: aed,
      currency: 'AED',
      incoterm: 'EXW',
      incotermPlace: null,
      leadWeeks: wk,
      kind: 'exact',
      ...extra,
    })),
    words: [],
    deadline: '2026-03-02',
    today: '2026-01-05',
  })
  const keyOf = new Map(sup.map((s, i) => [s.id, `S${i + 1}`]))
  const ranked = m.rows.flatMap((r) => {
    const x = rankCandidates(r, keyOf, {
      deadlineLabel: '2 Mar',
      lessonSuppliers: new Set(lessonSup.map((n) => `s${n}`)),
    })
    return x ? [x] : []
  })
  return {
    id,
    input: {
      enquiryId: id,
      ref: 'ENQ-2026-0001',
      deadline: '2026-03-02',
      lines: ranked,
      names: Object.fromEntries(sup.map((s, i) => [`S${i + 1}`, s.name])),
      lessons,
    },
    expect: Object.fromEntries(ranked.map((r) => [r.no, r.deterministic.pick])),
  }
}

export function buildRecommendCases(): RecommendCase[] {
  return [
    build('cheaper-late', 3, 2, [
      [1, 1, '4912.00', 8],
      [1, 2, '5186.00', 6],
      [2, 1, '6390.00', 12],
      [2, 2, '6702.00', 8],
      [3, 1, '7844.00', 7],
      [3, 2, '7516.00', 7],
    ]),
    build('single-quote', 2, 3, [
      [1, 3, '3318.00', 6],
      [2, 1, '1200.00', 4],
      [2, 2, '1180.00', 9],
    ]),
    build('alternative', 2, 2, [
      [1, 1, '11420.00', 9, { kind: 'alternative', isAlternativeMake: true }],
      [1, 2, '10866.00', 5],
      [2, 1, '900.00', 3],
      [2, 2, '950.00', 3],
    ]),
    build('validity', 2, 2, [
      [1, 1, '2000.00', 5, { validUntil: '2026-02-01' }],
      [1, 2, '2100.00', 5],
      [2, 1, '500.00', 5],
      [2, 2, '480.00', 5],
    ]),
    build('all-late', 2, 2, [
      [1, 1, '3000.00', 14],
      [1, 2, '3200.00', 12],
      [2, 1, '700.00', 16],
      [2, 2, '650.00', 18],
    ]),
    build(
      'lesson',
      3,
      3,
      [
        [1, 1, '1000.00', 4],
        [1, 2, '1040.00', 4],
        [1, 3, '1100.00', 2],
        [2, 1, '2500.00', 6],
        [2, 3, '2480.00', 7],
        [3, 2, '300.00', 3],
        [3, 3, '310.00', 3],
      ],
      ['{{S1}}: trims came three weeks late last time; check the promised date'],
      [1]
    ),
  ]
}
