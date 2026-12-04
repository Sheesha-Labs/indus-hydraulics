import { describe, expect, it } from 'vitest'
import {
  bucketOf,
  deskMinutesOf,
  formatOverdue,
  overdueKpis,
  overdueTone,
  waitsOnMatrix,
  overdueWeekStart,
  type OverdueItemLike,
} from './ageing'

const DESK = deskMinutesOf({ start: '09:00', end: '18:00' })

describe('overdue ageing', () => {
  it('buckets days-based items by real days and hours-based ones by working days', () => {
    expect(
      [30, 1440, 3 * 1440, 5 * 1440, 10 * 1440, 20 * 1440].map((m) => bucketOf(m, 'days', DESK))
    ).toEqual(['Under 1 day', '1–3 days', '1–3 days', '4–7 days', '8–14 days', 'Over 14 days'])
    expect(bucketOf(540, 'hours', DESK)).toBe('1–3 days')
    expect(bucketOf(539, 'hours', DESK)).toBe('Under 1 day')
  })

  it('formats as days, or hours and minutes under a day', () => {
    expect(formatOverdue(18 * 1440 + 30, 'days', DESK)).toBe('18 days')
    expect(formatOverdue(1440, 'days', DESK)).toBe('1 day')
    expect(formatOverdue(72, 'hours', DESK)).toBe('1 h 12 m')
    expect(formatOverdue(12, 'hours', DESK)).toBe('12 m')
    expect(formatOverdue(2 * DESK, 'hours', DESK)).toBe('2 days')
  })

  it('tones warn under 7 days, bad from 7', () => {
    expect(overdueTone(6 * 1440, 'days', DESK)).toBe('warn')
    expect(overdueTone(7 * 1440, 'days', DESK)).toBe('bad')
  })

  it('starts the week on Monday in Dubai', () => {
    expect(overdueWeekStart(new Date('2026-12-04T10:00:00+04:00')).toISOString()).toBe(
      '2026-11-29T20:00:00.000Z'
    )
    expect(overdueWeekStart(new Date('2026-11-29T23:30:00+04:00')).toISOString()).toBe(
      '2026-11-22T20:00:00.000Z'
    )
  })

  const now = new Date('2026-12-04T12:00:00+04:00')
  const item = (o: Partial<OverdueItemLike>): OverdueItemLike => ({
    itemType: 'supplier_rfq',
    waitsOn: 'helper',
    waitsOnUserId: 'h',
    overdueMinutes: 60,
    value: null,
    dueAt: '2026-12-01T10:00:00+04:00',
    createdAt: '2026-11-20T10:00:00+04:00',
    ref: 'R1',
    ...o,
  })

  it('computes the KPIs from the items', () => {
    const items = [
      item({
        overdueMinutes: 18 * 1440,
        itemType: 'invoice',
        waitsOn: 'owner',
        waitsOnUserId: 'o',
        value: 100,
        ref: 'INV1',
      }),
      item({ itemType: 'invoice', waitsOn: 'owner', waitsOnUserId: 'o', value: 50 }),
      item({
        itemType: 'quotation_not_sent',
        waitsOn: 'owner',
        waitsOnUserId: 'o',
        value: 25,
        createdAt: '2026-12-02T09:00:00+04:00',
      }),
      item({ itemType: 'callback', dueAt: '2026-12-04T09:00:00+04:00', overdueMinutes: 72 }),
    ]
    expect(overdueKpis(items, { now, deskMinutes: DESK, handledToday: 3 })).toEqual({
      count: 4,
      sinceMonday: 1,
      oldest: { text: '18 days', ref: 'INV1' },
      valueAtRisk: 175,
      receivables: { total: 150, count: 2 },
      withinSlaPct: 75,
    })
    expect(overdueKpis([], { now, deskMinutes: DESK, handledToday: 0 }).withinSlaPct).toBeNull()
  })

  it('counts by type and person with totals', () => {
    const m = waitsOnMatrix(
      [
        item({}),
        item({ waitsOn: 'assistant', waitsOnUserId: null }),
        item({ itemType: 'invoice', waitsOn: 'owner', waitsOnUserId: 'o' }),
      ],
      ['supplier_rfq', 'invoice'],
      [
        { id: 'o', label: 'Owner' },
        { id: 'h', label: 'Helper' },
      ]
    )
    expect(m.rows).toEqual([
      { type: 'supplier_rfq', values: [0, 1, 1], total: 2 },
      { type: 'invoice', values: [1, 0, 0], total: 1 },
    ])
    expect(m.totals).toEqual([1, 1, 1])
    expect(m.total).toBe(3)
  })
})
