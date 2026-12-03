import { describe, expect, it } from 'vitest'
import {
  channelsFor,
  inQuietHours,
  quietEnd,
  routeNotification,
  type NotificationRouteInput,
} from './route'

// Dubai is UTC+4 all year. Thu 2026-12-03 is a working day; Sat 2026-12-05 is a weekend; 2026-12-02 a holiday.
const HOLIDAYS = new Set(['2026-12-02'])
const isWorkingDay = (key: string) => {
  const d = new Date(`${key}T00:00:00Z`).getUTCDay()
  return d !== 0 && d !== 6 && !HOLIDAYS.has(key)
}
const at = (local: string) => new Date(`${local}+04:00`)
const user = {
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  weekendMode: 'urgent_only',
  travelModeUntil: null as Date | null,
  timezone: 'Asia/Dubai',
}
const base = (over: Partial<NotificationRouteInput> = {}): NotificationRouteInput => ({
  event: 'client_replied',
  channels: null,
  user,
  now: at('2026-12-03T10:00'),
  isWorkingDay,
  ...over,
})

describe('notification routing (board 181)', () => {
  it('uses the drawn default when nothing was saved', () => {
    expect(routeNotification(base())).toEqual({
      inApp: true,
      push: 'now',
      email: 'none',
      brief: true,
    })
    expect(channelsFor('supplier_late', null)).toEqual(['brief_only'])
    expect(channelsFor('callback_overdue', ['in_app', 'email'])).toEqual(['in_app', 'email'])
    expect(channelsFor('intake_not_reaching', null)).toEqual(['in_app', 'push', 'email'])
  })

  it('sends nothing for Brief only or Off', () => {
    expect(routeNotification(base({ channels: ['brief_only'] }))).toEqual({
      inApp: false,
      push: 'none',
      email: 'none',
      brief: true,
    })
    expect(routeNotification(base({ channels: ['off'] }))).toEqual({
      inApp: false,
      push: 'none',
      email: 'none',
      brief: false,
    })
  })

  it('holds push and email through quiet hours, wrapping midnight', () => {
    const late = routeNotification(
      base({ channels: ['in_app', 'push', 'email'], now: at('2026-12-03T23:15') })
    )
    expect(late.push).toEqual({ holdUntil: at('2026-12-04T07:00') })
    expect(late.email).toEqual({ holdUntil: at('2026-12-04T07:00') })
    const early = routeNotification(base({ now: at('2026-12-03T06:30') }))
    expect(early.push).toEqual({ holdUntil: at('2026-12-03T07:00') })
    // Urgent but not locked still holds.
    const urgent = routeNotification(base({ event: 'po_received', now: at('2026-12-03T23:15') }))
    expect(urgent.push).toEqual({ holdUntil: at('2026-12-04T07:00') })
  })

  it('lets only the locked alerts break quiet hours, weekends, holidays and travel', () => {
    for (const now of [at('2026-12-03T23:15'), at('2026-12-05T15:00'), at('2026-12-02T12:00')]) {
      expect(
        routeNotification(
          base({
            event: 'bank_detail_change',
            channels: ['off'],
            now,
            user: { ...user, weekendMode: 'off', travelModeUntil: at('2026-12-31T00:00') },
          })
        )
      ).toEqual({ inApp: true, push: 'now', email: 'now', brief: true })
    }
  })

  it('on a weekend afternoon, Urgent only keeps urgent pushes and briefs the rest', () => {
    const sat = at('2026-12-05T15:00')
    expect(routeNotification(base({ now: sat })).push).toBe('none')
    expect(routeNotification(base({ event: 'po_received', now: sat })).push).toBe('now')
    expect(
      routeNotification(base({ now: sat, user: { ...user, weekendMode: 'same_as_weekdays' } })).push
    ).toBe('now')
    expect(
      routeNotification(
        base({ event: 'po_received', now: sat, user: { ...user, weekendMode: 'off' } })
      ).push
    ).toBe('none')
  })

  it('treats a UAE holiday as a day off', () => {
    expect(routeNotification(base({ now: at('2026-12-02T12:00') })).push).toBe('none')
  })

  it('in travel mode, only urgent events push or email', () => {
    const travel = { ...user, travelModeUntil: at('2026-12-10T23:59') }
    expect(routeNotification(base({ user: travel })).push).toBe('none')
    expect(routeNotification(base({ event: 'high_value_enquiry', user: travel })).push).toBe('now')
    expect(
      routeNotification(base({ user: { ...user, travelModeUntil: at('2026-12-01T00:00') } })).push
    ).toBe('now')
  })

  it('reads quiet hours in the zone', () => {
    expect(inQuietHours(at('2026-12-03T21:59'), '22:00', '07:00', 'Asia/Dubai')).toBe(false)
    expect(inQuietHours(at('2026-12-03T22:00'), '22:00', '07:00', 'Asia/Dubai')).toBe(true)
    expect(inQuietHours(at('2026-12-03T13:00'), '12:00', '14:00', 'Asia/Dubai')).toBe(true)
    expect(inQuietHours(at('2026-12-03T13:00'), '09:00', '09:00', 'Asia/Dubai')).toBe(false)
    expect(quietEnd(at('2026-12-03T23:00'), '07:00', 'Asia/Dubai')).toEqual(at('2026-12-04T07:00'))
  })
})
