import { describe, expect, it } from 'vitest'
import {
  assignLanes,
  instantForSlot,
  slotFor,
  slotLabel,
  spanFor,
  todayColumn,
  weekBounds,
  weekDays,
  weekOf,
} from './slots'

const dxb = (local: string) => new Date(`${local}+04:00`)

describe('week grid (board 56)', () => {
  it('finds the Dubai week: Monday to Friday, a weekend belongs to the next week', () => {
    expect(weekOf(dxb('2026-12-09T10:00'))).toBe('2026-12-07')
    expect(weekOf(dxb('2026-12-07T00:10'))).toBe('2026-12-07')
    // Sunday 23:00 UTC is Monday 03:00 in Dubai.
    expect(weekOf(new Date('2026-12-06T23:00:00Z'))).toBe('2026-12-07')
    expect(weekOf(dxb('2026-12-05T12:00'))).toBe('2026-12-07')
    expect(weekDays('2026-12-07')).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
    ])
    expect(weekBounds('2026-12-07')).toEqual({
      from: dxb('2026-12-07T00:00'),
      to: dxb('2026-12-12T00:00'),
    })
  })

  it('places an instant in a slot, a strip, or outside the week', () => {
    expect(slotFor(dxb('2026-12-08T08:00'), '2026-12-07')).toEqual({
      kind: 'grid',
      day: 1,
      slot: 0,
      offsetMin: 0,
    })
    expect(slotFor(dxb('2026-12-08T10:45'), '2026-12-07')).toEqual({
      kind: 'grid',
      day: 1,
      slot: 5,
      offsetMin: 15,
    })
    expect(slotFor(dxb('2026-12-08T07:59'), '2026-12-07')).toEqual({ kind: 'earlier', day: 1 })
    expect(slotFor(dxb('2026-12-08T17:00'), '2026-12-07')).toEqual({ kind: 'later', day: 1 })
    expect(slotFor(dxb('2026-12-12T10:00'), '2026-12-07')).toEqual({ kind: 'outside' })
    expect(instantForSlot('2026-12-07', 2, 3)).toEqual(dxb('2026-12-09T09:30'))
    expect(slotLabel(17)).toBe('16:30')
  })

  it('spans at least one slot, rounding up', () => {
    expect(spanFor(5)).toBe(1)
    expect(spanFor(30)).toBe(1)
    expect(spanFor(45)).toBe(2)
    expect(spanFor(120)).toBe(4)
  })

  it('shares a column between overlapping items', () => {
    const lanes = assignLanes([
      { id: 'a', day: 0, start: 2, span: 4 },
      { id: 'b', day: 0, start: 3, span: 1 },
      { id: 'c', day: 0, start: 4, span: 1 },
      { id: 'd', day: 0, start: 8, span: 1 },
      { id: 'e', day: 1, start: 2, span: 1 },
    ])
    expect(lanes.get('a')).toEqual({ lane: 0, lanes: 2 })
    expect(lanes.get('b')).toEqual({ lane: 1, lanes: 2 })
    expect(lanes.get('c')).toEqual({ lane: 1, lanes: 2 })
    expect(lanes.get('d')).toEqual({ lane: 0, lanes: 1 })
    expect(lanes.get('e')).toEqual({ lane: 0, lanes: 1 })
  })

  it('knows today’s column', () => {
    expect(todayColumn('2026-12-07', dxb('2026-12-10T12:00'))).toBe(3)
    expect(todayColumn('2026-12-07', dxb('2026-12-13T12:00'))).toBe(-1)
  })
})
