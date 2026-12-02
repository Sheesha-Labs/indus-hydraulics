import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { add, compare, toDecimalString } from '../money/decimal'
import { roundingNote, roundSell, ruleFor, stepFor } from './round'
import type { RoundingRule } from './settings'

const AED: RoundingRule = { step: 5, stepAbove: 10, threshold: 5000 }

describe('roundSell (C13)', () => {
  it.each([
    ['4912.30', '4915.00', 'up_to_5'],
    ['4915.00', '4915.00', 'up_to_5'],
    ['4999.10', '5000.00', 'up_to_5'],
    ['5000.00', '5000.00', 'up_to_5'],
    ['5000.01', '5010.00', 'up_to_10'],
    ['5750.10', '5760.00', 'up_to_10'],
    ['0.01', '5.00', 'up_to_5'],
  ])('AED %s → %s', (from, to, applied) => {
    const r = roundSell(from, AED)
    expect(r.value).toBe(to)
    expect(r.applied).toBe(applied)
    expect(r.from).toBe(toDecimalString(from))
  })

  it('USD without a rule: 2 dp half-up, no commercial rounding', () => {
    expect(roundSell('3231.707', null)).toMatchObject({ value: '3231.71', applied: '2dp' })
    expect(roundSell('3231.7049', { step: 0.01 })).toMatchObject({
      value: '3231.70',
      applied: '2dp',
    })
  })

  it('the client rule wins over Settings', () => {
    const client: RoundingRule = { step: 10 }
    expect(ruleFor('AED', { AED }, client)).toBe(client)
    expect(ruleFor('AED', { AED })).toBe(AED)
    expect(ruleFor('USD', { AED })).toBeNull()
  })

  it('the board 154 note', () => {
    expect(roundingNote('AED', AED)).toBe('up to AED 5; AED 10 above 5,000')
    expect(roundingNote('USD', null)).toBe('USD prices at 2 decimals, no rounding')
  })

  it('property: rounding only goes up, by less than one step', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100_000_000 }), (cents) => {
        const x = toDecimalString(BigInt(cents) * 100n, 2)
        const r = roundSell(x, AED).value
        return compare(r, x) >= 0 && compare(r, add(x, stepFor(x, AED))) < 0
      })
    )
  })
})
