import { describe, expect, it } from 'vitest'
import { latestReadyDate, poBuffer, poRisk, slipDays } from './buffers'
import { resolveReadyDateText as read } from './ready-date'

describe('buffers', () => {
  it('14 Dec less 15 days freight is 29 Nov; a buffer of 20 at PO falls to 4 after a 16-day slip', () => {
    const latest = latestReadyDate('2026-12-14', 15)
    expect(latest).toBe('2026-11-29')
    expect(poBuffer(latest, '2026-11-09')).toBe(20)
    expect(poBuffer(latest, '2026-11-25')).toBe(4)
    expect(slipDays('2026-11-09', '2026-11-25')).toBe(16)
  })
  it('late, at risk, ahead, on track', () => {
    const base = { atRiskBufferDays: 7, slipAskDays: 3 }
    expect(poRisk({ ...base, buffer: -2, slip: 0 })).toBe('late')
    expect(poRisk({ ...base, buffer: 4, slip: 16 })).toBe('at_risk')
    expect(poRisk({ ...base, buffer: 20, slip: 5 })).toBe('at_risk')
    expect(poRisk({ ...base, buffer: 20, slip: -3 })).toBe('ahead')
    expect(poRisk({ ...base, buffer: 20, slip: 0 })).toBe('on_track')
    expect(poRisk({ ...base, buffer: null, slip: 0 })).toBe('on_track')
  })
})

describe('resolveReadyDateText', () => {
  const on = '2026-11-12'
  it('reads absolute dates, weeks and relative phrases', () => {
    expect(read('castings delayed, now ready 25 Nov', on)).toEqual({
      date: '2026-11-25',
      confidence: 'sure',
    })
    expect(read('ready on 25.11.2026', on).date).toBe('2026-11-25')
    expect(read('Ready date 2026-12-03', on).date).toBe('2026-12-03')
    expect(read('expected KW 48', on).date).toBe('2026-11-27')
    expect(read('in 10 days', on).date).toBe('2026-11-22')
    expect(read('end of next week', on).date).toBe('2026-11-20')
    expect(read('Nov 30th', on).date).toBe('2026-11-30')
    expect(read('15 Jan', '2026-12-20').date).toBe('2027-01-15')
  })
  it('never guesses day and month', () => {
    expect(read('ready 03/04', on)).toMatchObject({ date: null, confidence: 'unsure' })
    expect(read('ready 25/11', on).date).toBe('2026-11-25')
    expect(read('working on it', on)).toEqual({
      date: null,
      confidence: 'unsure',
      why: 'No ready date found',
    })
  })
})
