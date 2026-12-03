import { describe, expect, it } from 'vitest'
import { allIndusQ, highestIndusQ, parseIndusQ } from './indus-number'

describe('parseIndusQ', () => {
  it.each([
    ['INDUS/Q26941', 'INDUS/Q26941', 26941, null],
    ['INDUS/Q26941-R2', 'INDUS/Q26941-R2', 26941, 2],
    ['indus/q26941-r3', 'INDUS/Q26941-R3', 26941, 3],
    ['INDUS / Q 26941', 'INDUS/Q26941', 26941, null],
    ['INDUS-Q26941 - R2', 'INDUS/Q26941-R2', 26941, 2],
    ['Quotation INDUS Q10001 attached', 'INDUS/Q10001', 10001, null],
    ['INDUS/Q26941-R1', 'INDUS/Q26941', 26941, null],
  ])('%s → %s', (text, canonical, value, revision) => {
    expect(parseIndusQ(text)).toMatchObject({ canonical, value, revision })
  })

  it.each([
    'INDUS/INV2412-01',
    'Q26941',
    'INDUS/Q12',
    'XINDUS/Q26941',
    'INDUS/Q269410000000',
    '',
    null,
  ])('refuses %s', (text) => {
    expect(parseIndusQ(text)).toBeNull()
  })

  it('keeps the base number separate from the revision', () => {
    expect(parseIndusQ('INDUS/Q26941-R2')?.base).toBe('INDUS/Q26941')
  })
})

describe('allIndusQ / highestIndusQ', () => {
  it('finds every number once, in order', () => {
    const found = allIndusQ(
      'Re: INDUS/Q26941 and INDUS/Q26941-R2, also indus/q26942 and INDUS/Q26941'
    )
    expect(found.map((n) => n.canonical)).toEqual([
      'INDUS/Q26941',
      'INDUS/Q26941-R2',
      'INDUS/Q26942',
    ])
  })

  it('the highest is by base value; a revision never raises it', () => {
    const best = highestIndusQ([parseIndusQ('INDUS/Q26941-R9'), parseIndusQ('INDUS/Q26942'), null])
    expect(best?.value).toBe(26942)
    expect(highestIndusQ([])).toBeNull()
  })
})
