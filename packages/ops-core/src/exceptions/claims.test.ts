import { describe, expect, it } from 'vitest'
import { claimNetCost, claimNumber, insurerBlocked } from './claims'

describe('claims (board 199)', () => {
  it('numbers claims per order', () => {
    expect(claimNumber('SO-9001', 1)).toBe('CL-9001-01')
    expect(claimNumber('SO-2402-A', 12)).toBe('CL-2402A-12')
  })
  it('the board fixture: replacement EUR 1,620 recovered in full from the forwarder → net 0', () => {
    expect(
      claimNetCost({
        cost: { amount: '1620', currency: 'EUR' },
        recoveries: [{ amount: '1620', currency: 'EUR' }],
        excessAed: null,
        fx: { EUR: '4.0105' },
      })
    ).toEqual({ netAed: '0.0000', missingFx: [] })
  })
  it('adds the excess, converts, and reports a missing rate', () => {
    expect(
      claimNetCost({
        cost: { amount: '1000', currency: 'USD' },
        recoveries: [{ amount: '500', currency: 'AED' }],
        excessAed: '250',
        fx: { USD: '3.6725' },
      }).netAed
    ).toBe('3422.5000')
    expect(
      claimNetCost({
        cost: { amount: '10', currency: 'GBP' },
        recoveries: [],
        excessAed: null,
        fx: {},
      }).missingFx
    ).toEqual(['GBP'])
  })
  it('disables the insurer when the excess is at least the loss', () => {
    expect(insurerBlocked('800', 1000)).toBe('Excess AED 1,000 is more than the loss')
    expect(insurerBlocked('5000', 1000)).toBeNull()
    expect(insurerBlocked('5000', null)).toBeNull()
  })
})
