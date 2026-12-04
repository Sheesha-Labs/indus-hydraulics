import { describe, expect, it } from 'vitest'
import type { Fact } from './facts'
import { numberTokens, verifyInsight } from './insight-verify'

const FACTS: Fact[] = [
  {
    id: 'loss.price.count',
    text: '14 losses were on price',
    values: [
      { key: 'count', value: 14, display: '14' },
      { key: 'of', value: 34, display: '34' },
    ],
    weight: 5,
  },
  {
    id: 'winrate.value',
    text: 'Won value is 41%',
    values: [
      { key: 'pct', value: 41.03, display: '41%' },
      { key: 'won', value: 1_284_000, display: 'USD 1.28m' },
    ],
    weight: 2,
  },
  {
    id: 'gap.avg',
    text: 'gap',
    values: [
      { key: 'pct', value: -8.62, display: '−8.6%' },
      { key: 'count', value: 12.43, display: '12.43' },
    ],
    weight: 4,
  },
]

describe('insight verification', () => {
  it('accepts numbers that are in a cited fact, at the precision written', () => {
    expect(
      verifyInsight({ text: 'Price caused 14 of 34 losses.', factIds: ['loss.price.count'] }, FACTS)
    ).toEqual({ ok: true })
    expect(
      verifyInsight(
        { text: 'Won value reached USD 1.28m, 41% of the total.', factIds: ['winrate.value'] },
        FACTS
      )
    ).toEqual({ ok: true })
    expect(
      verifyInsight(
        { text: 'Winners were 8.6% below us; 12.4% of cases.', factIds: ['gap.avg'] },
        FACTS
      )
    ).toEqual({ ok: true })
  })

  it('rejects a number that no cited fact holds', () => {
    expect(
      verifyInsight({ text: 'Price caused 15 losses.', factIds: ['loss.price.count'] }, FACTS)
    ).toEqual({
      ok: false,
      reason: 'number 15 is not in a cited fact',
    })
    // The number exists, but in a fact that is not cited.
    expect(verifyInsight({ text: 'Won value 41%.', factIds: ['loss.price.count'] }, FACTS).ok).toBe(
      false
    )
  })

  it('rejects stock words, unknown facts, no citation and long text', () => {
    expect(
      verifyInsight(
        { text: 'We win where we hold stock in Dubai.', factIds: ['loss.price.count'] },
        FACTS
      )
    ).toEqual({ ok: false, reason: 'mentions stock' })
    expect(
      verifyInsight({ text: 'Shipped ex-stock.', factIds: ['loss.price.count'] }, FACTS).ok
    ).toBe(false)
    expect(verifyInsight({ text: 'Price mattered.', factIds: ['nope'] }, FACTS)).toEqual({
      ok: false,
      reason: 'unknown fact nope',
    })
    expect(verifyInsight({ text: 'Price mattered.', factIds: [] }, FACTS).ok).toBe(false)
    expect(verifyInsight({ text: 'x'.repeat(221), factIds: ['loss.price.count'] }, FACTS).ok).toBe(
      false
    )
  })

  it('rejects a company name for a masked scope', () => {
    const i = { text: 'Most price losses were with Example Buyer.', factIds: ['loss.price.count'] }
    expect(verifyInsight(i, FACTS, { masked: true, deniedNames: ['Example Buyer'] })).toEqual({
      ok: false,
      reason: 'names a company',
    })
    expect(verifyInsight(i, FACTS, { masked: false, deniedNames: ['Example Buyer'] }).ok).toBe(true)
  })

  it('normalises thousands separators and k / m suffixes', () => {
    expect(numberTokens('USD 1,284,000 and 312k and 1.28m and −8.6%').map((t) => t.value)).toEqual([
      1284000, 312000, 1280000, -8.6,
    ])
  })
})
