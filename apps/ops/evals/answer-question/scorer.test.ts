import { describe, expect, it } from 'vitest'
import { ANSWER_CASES } from './cases'
import { scoreAnswers } from './scorer'

describe('answer-question scorer', () => {
  it('passes exact matches and names the field that differs', () => {
    const c = ANSWER_CASES[0]!
    expect(
      scoreAnswers([
        {
          c,
          got: {
            type: 'supplier_quotes_for_part',
            part: '6316-c3',
            includeEquivalents: false,
            sort: 'newest',
            limit: 1,
          },
        },
      ]).passed
    ).toBe(1)
    const bad = scoreAnswers([{ c, got: { type: 'orders', limit: 1 } }])
    expect(bad.failures[0]!.what).toMatch(/^type:/)
  })
  it('has twenty-three cases (S35-T04 added three rfq_coverage)', () =>
    expect(ANSWER_CASES).toHaveLength(23))
})
