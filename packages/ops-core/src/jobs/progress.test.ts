import { describe, expect, it } from 'vitest'
import { etaSeconds, formatEta, shouldWrite } from './progress'

describe('long-job progress (S36-T04)', () => {
  it('no ETA until three samples; then the smoothed rate', () => {
    const s = [
      { done: 0, at: 0 },
      { done: 100, at: 10_000 },
    ]
    expect(etaSeconds(s, 1000)).toBeNull()
    expect(etaSeconds([...s, { done: 200, at: 20_000 }], 1000)).toBe(80)
    expect(etaSeconds([...s, { done: 200, at: 20_000 }], null)).toBeNull()
  })

  it('writes the ETA in words', () => {
    expect(formatEta(null)).toBeNull()
    expect(formatEta(30)).toBe('less than a minute left')
    expect(formatEta(8 * 60)).toBe('about 8 min left')
    expect(formatEta(100 * 60)).toBe('about 1 h 40 min left')
    expect(formatEta(120 * 60)).toBe('about 2 h left')
  })

  it('100 updates over 100 s write at most 21 times; the finish always writes', () => {
    let last: { done: number; at: number } | null = null
    let writes = 0
    for (let i = 1; i <= 100; i++) {
      const next = { done: i * 10, at: i * 1000, total: 1000, finished: i === 100 }
      if (shouldWrite(last, next)) {
        writes += 1
        last = { done: next.done, at: next.at }
      }
    }
    expect(writes).toBeLessThanOrEqual(21)
    expect(
      shouldWrite({ done: 999, at: 0 }, { done: 1000, at: 1, total: 1000, finished: true })
    ).toBe(true)
  })
})
