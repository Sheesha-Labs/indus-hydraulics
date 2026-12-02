import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { compare, sub, toDecimalString } from '../money/decimal'
import { sellAt } from '../landed/compute'
import { markupOf, marginOf, pctLabel, sellFromMargin } from './margin'
import { roundSell } from './round'

describe('margin on sell (C38)', () => {
  it('board 107: landed 2,915.00 → 3,312.50 at 12% and 3,231.71 at 9.8% (USD, 2 dp)', () => {
    expect(sellFromMargin('2915.00', '12')).toBe('3312.5000')
    expect(roundSell(sellFromMargin('2915.00', '9.8'), null).value).toBe('3231.71')
    // S16's sellAt is the same rule.
    expect(sellAt('2915.00', '9.8')).toBe('3231.71')
  })

  it('board 154 totals: landed 258,640, sell 305,880 → GP 47,240, margin 15.4%, markup 18.3%', () => {
    expect(toDecimalString(sub('305880', '258640'), 0)).toBe('47240')
    expect(toDecimalString(marginOf('305880', '258640'), 2)).toBe('15.44')
    expect(toDecimalString(markupOf('305880', '258640'), 2)).toBe('18.26')
    expect(pctLabel(marginOf('305880', '258640'))).toBe('15.4')
    expect(pctLabel(markupOf('305880', '258640'))).toBe('18.3')
  })

  it('refuses a margin of 100% or more and a zero sell', () => {
    expect(() => sellFromMargin('10', '100')).toThrow(RangeError)
    expect(() => marginOf('0', '10')).toThrow(RangeError)
  })

  it('property: marginOf(sellFromMargin(l, m), l) is m (within 0.001 pt for a landed cost of 100 or more)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 10_000, max: 50_000_000 }),
        fc.integer({ min: 0, max: 900 }),
        (cents, tenths) => {
          const l = toDecimalString(BigInt(cents) * 100n, 2)
          const m = (tenths / 10).toFixed(1)
          const back = marginOf(sellFromMargin(l, m), l)
          const d = sub(back, m)
          return compare(d < 0n ? -d : d, '0.0010') <= 0
        }
      )
    )
  })
})
