import { describe, expect, it } from 'vitest'
import { computeConfidence } from './confidence'
import { FALLBACK_SECOND_OPTION, pickTwoBest, unsureQuestionSchema, UNSURE_KINDS } from './unsure'

describe('the one Unsure pattern (S36-T02)', () => {
  const q = {
    kind: 'price_ambiguity',
    question: 'Is this 1,560.00 per piece or per set?',
    evidence: [{ text: 'Unit price 1.560,00 (no unit)' }],
    options: [
      { key: 'piece', label: 'EUR 1,560.00 per piece', score: 0.6 },
      { key: 'set', label: 'EUR 1,560.00 per set', score: 0.4 },
    ],
    somethingElse: { mode: 'free_value', hint: 'Type the price and its unit' },
  }

  it('the question has exactly two options and ends with "?"', () => {
    expect(unsureQuestionSchema.safeParse(q).success).toBe(true)
    expect(unsureQuestionSchema.safeParse({ ...q, options: [q.options[0]] }).success).toBe(false)
    expect(
      unsureQuestionSchema.safeParse({ ...q, options: [...q.options, q.options[0]] }).success
    ).toBe(false)
    expect(unsureQuestionSchema.safeParse({ ...q, question: 'Per piece' }).success).toBe(false)
  })

  it('picks the two best by score, then recency, then key', () => {
    const [a, b] = pickTwoBest(
      [
        { key: 'c', label: 'C', score: 0.5, at: '2026-12-01' },
        { key: 'a', label: 'A', score: 0.9 },
        { key: 'b', label: 'B', score: 0.5, at: '2026-12-03' },
      ],
      'reply_attribution'
    )
    expect([a.key, b.key]).toEqual(['a', 'b'])
  })

  it('every kind has a safe second option, and the two are always distinct', () => {
    for (const kind of UNSURE_KINDS) {
      const [one, two] = pickTwoBest([{ key: 'x', label: 'X', score: 1 }], kind)
      expect(one.key).toBe('x')
      expect(two.label).toBe(FALLBACK_SECOND_OPTION[kind])
      const [e1, e2] = pickTwoBest([], kind)
      expect(e1.key).not.toBe(e2.key)
      const [d1, d2] = pickTwoBest(
        [
          { key: 'x', label: 'X', score: 1 },
          { key: 'x', label: 'X again', score: 0.9 },
        ],
        kind
      )
      expect(d1.key).not.toBe(d2.key)
    }
  })

  it('confidence comes from code checks; the model never raises it', () => {
    const ok = { span: 'exact', parsersAgree: true, inRange: true, candidates: 1 } as const
    expect(computeConfidence(ok)).toBe('Sure')
    expect(computeConfidence({ ...ok, span: 'fuzzy' })).toBe('Likely')
    expect(computeConfidence({ ...ok, modelSays: 'unsure' })).toBe('Likely')
    expect(computeConfidence({ ...ok, span: 'none', modelSays: 'sure' })).toBe('Unsure')
    expect(computeConfidence({ ...ok, parsersAgree: false })).toBe('Unsure')
    expect(computeConfidence({ ...ok, inRange: false })).toBe('Unsure')
    expect(computeConfidence({ ...ok, candidates: 2 })).toBe('Unsure')
  })
})
