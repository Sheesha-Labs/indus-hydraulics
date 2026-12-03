import { describe, expect, it } from 'vitest'
import { lossGap } from './loss-gap'

describe('loss gap', () => {
  it('is the gap to our quote and, when landed is above the winner, how far', () => {
    expect(lossGap({ winning: 128_500, ourTotal: 142_000, landedTotal: 137_500 })).toEqual({
      gapPct: -9.5,
      costAbovePct: 7,
      linesAbove: null,
      sentence: '−9.5% · our cost was 7% above',
    })
  })
  it('has no cost line when landed is below the winner, and none without a price', () => {
    expect(
      lossGap({ winning: 130_000, ourTotal: 142_000, landedTotal: 120_000 }).costAbovePct
    ).toBeNull()
    expect(lossGap({ winning: null, ourTotal: 142_000, landedTotal: 120_000 })).toEqual({
      gapPct: null,
      costAbovePct: null,
      linesAbove: null,
      sentence: null,
    })
  })
  it('counts lines whose landed cost alone was above the winning price', () => {
    expect(
      lossGap({
        winning: 100,
        ourTotal: 110,
        landedTotal: null,
        lines: [
          { winning: 10, landed: 12 },
          { winning: 10, landed: 8 },
          { winning: null, landed: 9 },
        ],
      }).linesAbove
    ).toEqual({ above: 1, of: 2 })
  })
})
