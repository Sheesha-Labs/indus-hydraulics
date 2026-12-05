import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { monthWindows } = await import('./backfill')

/** The past-mail windows (2026-12-05): "3 months" on 5 Dec reads from 5 Sep, split into calendar months. */
describe('monthWindows', () => {
  const now = new Date('2026-12-05T10:00:00Z')
  const day = (epoch: number) => new Date(epoch * 1000).toISOString().slice(0, 10)

  it('reads exactly the months asked for, from the same day, newest first', () => {
    const w = monthWindows(3, now)
    expect(w.map((x) => x.ym)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09'])
    expect(day(w[3]!.after)).toBe('2026-09-05')
    expect(day(w[2]!.after)).toBe('2026-10-01')
    expect(w[0]!.before).toBe(Math.floor(now.getTime() / 1000) + 1)
  })

  it('needs no partial month on the 1st', () => {
    const w = monthWindows(3, new Date('2026-12-01T00:00:00Z'))
    expect(w.map((x) => x.ym)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09'])
    expect(day(w[3]!.after)).toBe('2026-09-01')
  })

  it('12 months reaches the same day a year ago', () => {
    const w = monthWindows(12, now)
    expect(w).toHaveLength(13)
    expect(day(w.at(-1)!.after)).toBe('2025-12-05')
  })
})
