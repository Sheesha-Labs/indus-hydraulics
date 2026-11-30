import { describe, expect, it } from 'vitest'
import { DEFAULT_COUNTRY_WEEKENDS } from '../calendar/weekends'
import { computeReplyBy, replyByRuleText } from './reply-by'

/** S12-T04 reply-by table (UAE weekend Sat–Sun). Dates are 2026. */
const rule = { workingDays: 3, beforeClientDeadline: 2, extraDaysCountries: ['CN', 'JP'] }
const d = (s: string) => {
  const [year, month, day] = s.split('-').map(Number) as [number, number, number]
  return { year, month, day }
}
const k = (c: { year: number; month: number; day: number }) =>
  `${c.year}-${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`
const holidays = [{ country: 'AE', date: '2026-12-02', kind: 'public_holiday' as const }]

describe('computeReplyBy', () => {
  it.each<[string, string, string | null, string | null, string, boolean, string]>([
    ['Mon, no deadline, UAE', '2026-11-23', null, 'AE', '2026-11-26', false, 'working_days'],
    [
      'Thu, no deadline → over the weekend',
      '2026-11-26',
      null,
      'AE',
      '2026-12-01',
      false,
      'working_days',
    ],
    [
      'Fri → Mon, Tue, then Thu (UAE holiday Wed)',
      '2026-11-27',
      null,
      'AE',
      '2026-12-03',
      false,
      'working_days',
    ],
    ['Sat send: Monday is day 0', '2026-11-28', null, 'AE', '2026-12-04', false, 'working_days'],
    ['deadline earlier', '2026-11-23', '2026-11-27', 'AE', '2026-11-25', false, 'deadline'],
    ['deadline later', '2026-11-23', '2026-12-15', 'AE', '2026-11-26', false, 'working_days'],
    ['JP supplier +1', '2026-11-23', null, 'JP', '2026-11-27', false, 'working_days'],
    ['CN supplier +1 over weekend', '2026-11-25', null, 'cn', '2026-12-01', false, 'working_days'],
    ['US supplier no extra', '2026-11-23', null, 'US', '2026-11-26', false, 'working_days'],
    ['deadline tomorrow → floor', '2026-11-23', '2026-11-24', 'AE', '2026-11-24', true, 'floor'],
    ['deadline today → floor', '2026-11-23', '2026-11-23', 'AE', '2026-11-24', true, 'floor'],
    ['deadline earlier and JP', '2026-11-23', '2026-11-27', 'JP', '2026-11-26', false, 'deadline'],
    ['no country', '2026-11-23', null, null, '2026-11-26', false, 'working_days'],
  ])('%s', (_l, send, deadline, country, want, tight, basis) => {
    const r = computeReplyBy({
      sendDate: d(send),
      clientDeadline: deadline ? d(deadline) : null,
      supplierCountry: country,
      rule,
      holidays,
      weekends: DEFAULT_COUNTRY_WEEKENDS,
    })
    expect([k(r.date), r.tooTight, r.basis]).toEqual([want, tight, basis])
  })

  it('states the rule as people read it', () => {
    expect(replyByRuleText(rule, '20 Nov')).toBe(
      'Default 3 working days from send, or 2 before the client deadline (20 Nov), whichever is earlier; China and Japan get one more day.'
    )
    expect(replyByRuleText({ ...rule, extraDaysCountries: [] }, null)).toBe(
      'Default 3 working days from send, or 2 before the client deadline, whichever is earlier.'
    )
    expect(replyByRuleText({ ...rule, extraDaysCountries: ['XX'] }, null)).toContain(
      'XX get one more day'
    )
  })
})
