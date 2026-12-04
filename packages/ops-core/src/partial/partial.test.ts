import { describe, expect, it } from 'vitest'
import { lineCoverage, suggestedFollowUpKind } from './coverage'
import { dayOfClock, extendGiveUp, giveUpDate, type Calendar } from './give-up'

// UAE weekend Saturday and Sunday (6, 0); National Day holidays on 2 and 3 December 2026.
const cal: Calendar = {
  country: 'AE',
  weekends: { default: [6, 0], byCountry: {} },
  holidays: [
    { country: 'AE', date: '2026-12-02', kind: 'public_holiday' },
    { country: 'AE', date: '2026-12-03', kind: 'public_holiday' },
  ],
}

describe('give-up clock', () => {
  it('counts 10 working days past weekends and holidays', () => {
    // Sent Thursday 26 November: 27, 30 Nov, 1, 4, 7, 8, 9, 10, 11, 14 Dec.
    expect(giveUpDate('2026-11-26', 10, cal)).toBe('2026-12-14')
  })
  it('a send on a weekend starts from the next working day', () => {
    expect(giveUpDate('2026-11-28', 1, cal)).toBe('2026-12-01')
  })
  it('says which day of the clock it is, and when it is due', () => {
    expect(dayOfClock('2026-11-26', '2026-11-26', '2026-12-14', cal)).toEqual({
      day: 1,
      of: 10,
      label: 'Day 1 of 10',
      due: false,
    })
    expect(dayOfClock('2026-12-04', '2026-11-26', '2026-12-14', cal).label).toBe('Day 5 of 10')
    expect(dayOfClock('2026-12-14', '2026-11-26', '2026-12-14', cal)).toMatchObject({
      day: 10,
      due: true,
    })
  })
  it('extends by 5 more working days', () => {
    expect(extendGiveUp('2026-12-14', 5, cal)).toBe('2026-12-21')
  })
})

describe('coverage', () => {
  it('reads "11 of 12 quoted · 1 to follow"', () => {
    const lines = Array.from({ length: 12 }, (_, i) => ({
      lineNo: i + 1,
      status: i === 11 ? ('to_follow' as const) : ('quoted' as const),
    }))
    expect(lineCoverage(lines)).toMatchObject({
      quoted: 11,
      toFollow: 1,
      toFollowLineNos: [12],
      sentence: '11 of 12 quoted · 1 to follow',
    })
    expect(
      lineCoverage([...lines.slice(0, 11), { lineNo: 12, status: 'not_quoted' }]).sentence
    ).toBe('11 of 12 quoted · 1 not quoted')
  })
  it('supplementary by default; ask each time suggests nothing', () => {
    expect(suggestedFollowUpKind('supplementary')).toBe('supplementary')
    expect(suggestedFollowUpKind('revision')).toBe('revision')
    expect(suggestedFollowUpKind('ask_each_time')).toBeNull()
  })
})
