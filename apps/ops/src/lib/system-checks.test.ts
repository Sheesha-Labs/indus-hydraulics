import { describe, expect, it } from 'vitest'
import { fxStale, isRateLimit, zohoStateOf } from './system-checks'

const now = new Date('2026-12-04T08:00:00Z') // 12:00 Dubai
const ago = (m: number) => new Date(now.getTime() - m * 60_000)
const opts = { workingHours: true, failingAfterMinutes: 45 }

describe('system checks (S36-T01)', () => {
  it('Zoho: error or disconnected is failing; a late sync in working hours is failing; 429 is degraded', () => {
    const base = { status: 'connected', lastSyncAt: ago(10), lastError: null, updatedAt: ago(10) }
    expect(zohoStateOf(base, now, opts)).toBeNull()
    expect(
      zohoStateOf({ ...base, status: 'error', lastError: 'invalid oauth token' }, now, opts)
    ).toMatchObject({
      state: 'failing',
      message: 'invalid oauth token',
    })
    expect(zohoStateOf({ ...base, lastSyncAt: ago(46) }, now, opts)).toMatchObject({
      state: 'failing',
    })
    expect(
      zohoStateOf({ ...base, lastSyncAt: ago(46) }, now, { ...opts, workingHours: false })
    ).toBeNull()
    expect(zohoStateOf({ ...base, lastError: 'HTTP 429 code 1070' }, now, opts)).toEqual({
      state: 'degraded',
    })
    expect(zohoStateOf({ ...base, status: 'not_connected' }, now, opts)).toBeNull()
    expect(isRateLimit('code 1070')).toBe(true)
  })

  it('FX: late after 10:30 Dubai on a working day without today’s rates; never on a holiday', () => {
    const at = (hhmm: string) => new Date(`2026-12-04T${hhmm}:00+04:00`)
    expect(fxStale(at('10:29'), { workingDay: true, staleAfter: '10:30', haveToday: false })).toBe(
      false
    )
    expect(fxStale(at('10:30'), { workingDay: true, staleAfter: '10:30', haveToday: false })).toBe(
      true
    )
    expect(fxStale(at('11:00'), { workingDay: true, staleAfter: '10:30', haveToday: true })).toBe(
      false
    )
    expect(fxStale(at('11:00'), { workingDay: false, staleAfter: '10:30', haveToday: false })).toBe(
      false
    )
  })
})
