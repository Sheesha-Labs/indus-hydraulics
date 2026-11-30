import { describe, expect, it } from 'vitest'
import { capState, estimateRunCost, formatEstimate, planSubCaps } from './research-caps'

describe('planSubCaps', () => {
  it('splits what is left equally between groups with work, then between their regions', () => {
    const p = planSubCaps({
      capUsd: '5',
      extraAllowanceUsd: '0',
      spentUsd: '1.000000',
      minSweepUsd: '0.30',
      groups: [
        { id: 'g3', remainingRegions: 4 },
        { id: 'g4', remainingRegions: 5 },
        { id: 'g2', remainingRegions: 0 },
      ],
    })
    expect(p.get('g3')).toEqual({ groupCapUsd: '2.000000', sweepCapUsd: '0.500000' })
    expect(p.get('g4')).toEqual({ groupCapUsd: '2.000000', sweepCapUsd: '0.400000' })
    expect(p.has('g2')).toBe(false)
  })

  it('a finished group leaves its share to the others (roll-over)', () => {
    const before = planSubCaps({
      capUsd: '5',
      extraAllowanceUsd: '0',
      spentUsd: '0',
      minSweepUsd: '0.30',
      groups: [
        { id: 'a', remainingRegions: 5 },
        { id: 'b', remainingRegions: 5 },
      ],
    })
    expect(before.get('b')!.groupCapUsd).toBe('2.500000')
    const after = planSubCaps({
      capUsd: '5',
      extraAllowanceUsd: '0',
      spentUsd: '1.000000',
      minSweepUsd: '0.30',
      groups: [
        { id: 'a', remainingRegions: 0 },
        { id: 'b', remainingRegions: 5 },
      ],
    })
    expect(after.get('b')).toEqual({ groupCapUsd: '4.000000', sweepCapUsd: '0.800000' })
  })

  it('a sweep never gets less than the floor, nor more than what is left', () => {
    const p = planSubCaps({
      capUsd: '5',
      extraAllowanceUsd: '0',
      spentUsd: '4.800000',
      minSweepUsd: '0.30',
      groups: [{ id: 'a', remainingRegions: 5 }],
    })
    expect(p.get('a')!.sweepCapUsd).toBe('0.200000')
    const q = planSubCaps({
      capUsd: '5',
      extraAllowanceUsd: '0',
      spentUsd: '4.000000',
      minSweepUsd: '0.30',
      groups: [{ id: 'a', remainingRegions: 5 }],
    })
    expect(q.get('a')!.sweepCapUsd).toBe('0.300000')
  })

  it('the extension adds to what is left', () => {
    const p = planSubCaps({
      capUsd: '5',
      extraAllowanceUsd: '3',
      spentUsd: '5.000000',
      minSweepUsd: '0.30',
      groups: [
        { id: 'g3', remainingRegions: 1 },
        { id: 'g5', remainingRegions: 1 },
      ],
    })
    expect(p.get('g3')).toEqual({ groupCapUsd: '1.500000', sweepCapUsd: '1.500000' })
  })
})

describe('capState and the estimate', () => {
  it('reached at or over the cap plus the extension', () => {
    expect(capState('4.999999', '5', '0')).toBe('ok')
    expect(capState('5.000000', '5', '0')).toBe('reached')
    expect(capState('5.000000', '5', '3')).toBe('ok')
  })

  it('uses the default average until 20 sweeps are measured, never above the cap', () => {
    const d = estimateRunCost({ groups: 4, regions: 5, capUsd: '5', measuredSweepCosts: [] })
    expect(d).toMatchObject({ lowUsd: '5.000000', highUsd: '5.000000', measured: false })
    const m = estimateRunCost({
      groups: 4,
      regions: 5,
      capUsd: '5',
      measuredSweepCosts: Array.from({ length: 20 }, () => '0.200000'),
    })
    expect(m).toMatchObject({ lowUsd: '2.000000', highUsd: '4.000000', measured: true })
    expect(formatEstimate(m.lowUsd, m.highUsd)).toBe('USD 2–4')
    expect(formatEstimate('0.600000', '1.200000')).toBe('USD 0.60–1.20')
    expect(formatEstimate('5.000000', '5.000000')).toBe('USD 5.00')
  })
})
