import { describe, expect, it } from 'vitest'
import {
  isSpellingVariant,
  matchUsable,
  orderPair,
  relationFromWebsite,
  unionEquivalents,
} from './equivalence'

describe('equivalents (board 165)', () => {
  it('stores a pair once, smaller id first', () => {
    expect(orderPair('b', 'a')).toEqual(['a', 'b'])
    expect(orderPair('a', 'b')).toEqual(['a', 'b'])
  })
  it('maps the website compatibility values', () => {
    expect(relationFromWebsite('direct')).toBe('equivalent')
    expect(relationFromWebsite('superseded_by_us')).toBe('equivalent')
    expect(relationFromWebsite('compatible')).toBe('alternative')
  })
  it('an Ops not-equivalent beats a website equivalent; proposals do not count', () => {
    const r = unionEquivalents(
      [
        { a: 'y', b: 'x', relation: 'not_equivalent', origin: 'manual', status: 'accepted' },
        { a: 'p', b: 'q', relation: 'equivalent', origin: 'learned', status: 'proposed' },
        { a: 'm', b: 'n', relation: 'equivalent', origin: 'learned', status: 'rejected' },
      ],
      [
        { a: 'x', b: 'y', compatibility: 'direct' },
        { a: 'p', b: 'q', compatibility: 'compatible' },
      ]
    )
    expect(r.find((p) => p.a === 'x')).toEqual({
      a: 'x',
      b: 'y',
      relation: 'not_equivalent',
      origin: 'manual',
      overridesWebsite: true,
    })
    expect(r.find((p) => p.a === 'p')).toMatchObject({ relation: 'alternative', origin: 'website' })
    expect(r.find((p) => p.a === 'm')).toMatchObject({ relation: 'not_equivalent' })
  })
  it('says how each relation is used and spots spelling variants', () => {
    expect(matchUsable('equivalent')).toBe('match')
    expect(matchUsable('alternative')).toBe('offer_with_consent')
    expect(matchUsable('not_equivalent')).toBe('do_not_offer')
    expect(
      isSpellingVariant({ partNoNorm: '6316C3', brand: '' }, { partNoNorm: '6316C3', brand: 'X' })
    ).toBe(true)
    expect(
      isSpellingVariant({ partNoNorm: '6316C3', brand: 'Y' }, { partNoNorm: '6316C3', brand: 'X' })
    ).toBe(false)
  })
})
