import { describe, expect, it } from 'vitest'
import { addWorkingMinutes, callbackPromise, type PromiseRule } from './promise'

// Gulf time is UTC+4 all year: 10:00 Dubai = 06:00Z.
const at = (iso: string) => new Date(`${iso}+04:00`)
const dubai = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(d)
    .replace(' at ', ', ')

const RULE: PromiseRule = {
  promiseMinutes: 60,
  alertMinutes: 45,
  hours: { start: '09:00', end: '18:00' },
  // Fixture only: Wednesday 2 December 2026 a holiday; 15–16 Feb 2027 Ramadan hours 10:00–15:00.
  holidays: [
    { country: 'AE', date: '2026-12-02', kind: 'public_holiday' },
    { country: 'AE', date: '2027-02-15', kind: 'ramadan', hoursStart: '10:00', hoursEnd: '15:00' },
  ],
  weekends: { default: [6, 0], byCountry: { AE: [6, 0] } },
}

describe('callbackPromise', () => {
  it.each([
    ['Mon 10:00', '2026-11-30T10:00', 'Mon 30 Nov, 11:00', 'Mon 30 Nov, 10:45', false],
    [
      'Mon 17:30 (30 min left Monday)',
      '2026-11-30T17:30',
      'Tue 1 Dec, 09:30',
      'Tue 1 Dec, 09:15',
      false,
    ],
    [
      'Fri 21:15 (after hours, the weekend skipped)',
      '2026-12-04T21:15',
      'Mon 7 Dec, 10:00',
      'Mon 7 Dec, 09:45',
      true,
    ],
    [
      'a holiday, Wed 2 Dec 11:00',
      '2026-12-02T11:00',
      'Thu 3 Dec, 10:00',
      'Thu 3 Dec, 09:45',
      true,
    ],
    ['before opening, Tue 07:10', '2026-12-01T07:10', 'Tue 1 Dec, 10:00', 'Tue 1 Dec, 09:45', true],
    [
      'Ramadan hours, Mon 15 Feb 14:30',
      '2027-02-15T14:30',
      'Tue 16 Feb, 09:30',
      'Tue 16 Feb, 09:15',
      false,
    ],
    [
      'Ramadan, before its opening 09:30',
      '2027-02-15T09:30',
      'Mon 15 Feb, 11:00',
      'Mon 15 Feb, 10:45',
      true,
    ],
  ])('%s', (_label, received, due, alert, afterHours) => {
    const p = callbackPromise(at(received), RULE)
    expect(dubai(p.dueAt)).toBe(due)
    expect(dubai(p.alertAt)).toBe(alert)
    expect(p.afterHours).toBe(afterHours)
  })

  it('an alert at or past the promise falls on the promise', () => {
    const p = callbackPromise(at('2026-11-30T10:00'), { ...RULE, alertMinutes: 90 })
    expect(p.alertAt.getTime()).toBe(p.dueAt.getTime())
  })

  it('a request at the closing minute starts the next morning', () => {
    expect(dubai(addWorkingMinutes(at('2026-11-30T18:00'), 60, RULE))).toBe('Tue 1 Dec, 10:00')
  })

  it('0 minutes inside hours is now; outside hours, the next opening', () => {
    expect(dubai(addWorkingMinutes(at('2026-11-30T12:34'), 0, RULE))).toBe('Mon 30 Nov, 12:34')
    expect(dubai(addWorkingMinutes(at('2026-12-05T12:00'), 0, RULE))).toBe('Mon 7 Dec, 09:00')
  })

  it('a long promise spans several days, skipping the holiday', () => {
    // Mon 60 + Tue 540 + (Wed holiday) + Thu 60.
    expect(dubai(addWorkingMinutes(at('2026-11-30T17:00'), 9 * 60 + 120, RULE))).toBe(
      'Thu 3 Dec, 10:00'
    )
  })
})
