import { describe, expect, it } from 'vitest'
import { importEstimate } from './estimate'

const small = { inputPerMtok: 1, outputPerMtok: 5 }
const large = { inputPerMtok: 3, outputPerMtok: 15 }

describe('importEstimate', () => {
  it('rounds time up to whole hours from the Gmail quota plus the batch turnaround', () => {
    // 21,300 messages: 21,300 × (20 + 0.6 × 120) = 1,959,600 units ≈ 653 min + 60 → 12 h.
    const e = importEstimate({ messages: { sales: 14_800, purchase: 6_500 }, small, large })
    expect(e.hours).toBe(12)
    expect(e.messages).toBe(21_300)
  })
  it('costs Batches rates per thread; more mail costs more', () => {
    const a = importEstimate({
      messages: { sales: 3_000 },
      threads: { sales: 1_000 },
      small,
      large,
    })
    const b = importEstimate({
      messages: { sales: 6_000 },
      threads: { sales: 2_000 },
      small,
      large,
    })
    expect(a.usd).toBeGreaterThan(0)
    expect(b.usd).toBeGreaterThan(a.usd)
    // 600 classifications × (2,500 + 1,500)/1e6 × 0.5 = 1.20; 150 extractions × (12,000 + 12,000)/1e6 × 0.5 = 1.80;
    // 60 namings × (1,800 + 1,500)/1e6 × 0.5 = 0.099 → 3.10 (rounded up to the cent)
    expect(a.usd).toBe(3.1)
  })
  it('nothing to read is no time and no cost', () => {
    expect(importEstimate({ messages: {}, small, large })).toEqual({
      hours: 0,
      usd: 0,
      messages: 0,
      threads: 0,
    })
  })
})
