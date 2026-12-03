/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, userEvent } from '../lib/test-dom'
import WeekCalendar, { type WeekItem } from './WeekCalendar'

/** Board 56's calendar (S30-T05): blocks in their slots, derived events read-only, drag snaps, "Move to…". */
afterEach(cleanup)

// jsdom has no PointerEvent: a MouseEvent carries the coordinates the drag reads.
if (typeof window !== 'undefined' && !('PointerEvent' in window))
  Object.assign(window, { PointerEvent: class extends MouseEvent {} })

const MONDAY = '2026-12-07'
const at = (local: string) => new Date(`${local}+04:00`).toISOString()
const items: WeekItem[] = [
  {
    id: 't1',
    title: 'Call the client',
    sub: 'ENQ-2026-0001',
    at: at('2026-12-08T10:00'),
    durationMinutes: 60,
    tone: 'call',
    movable: true,
    href: '/tasks?task=t1',
  },
  {
    id: 'inspection:1',
    title: 'Inspection',
    sub: 'PO-1',
    at: at('2026-12-09T09:00'),
    durationMinutes: 30,
    tone: 'inspection',
    movable: false,
    href: '/orders/SO-1',
  },
  {
    id: 't2',
    title: 'Early bird',
    at: at('2026-12-07T07:00'),
    durationMinutes: 30,
    tone: 'task',
    movable: true,
    href: '/tasks?task=t2',
  },
]

describe('WeekCalendar', () => {
  it('draws the week with today marked and blocks as buttons', () => {
    render(<WeekCalendar monday={MONDAY} items={items} now={at('2026-12-09T11:07')} />)
    expect(screen.getByRole('grid', { name: 'Week of 2026-12-07' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Wed 9' })).toHaveAttribute(
      'aria-current',
      'date'
    )
    expect(screen.getByRole('button', { name: /Call the client/ })).toHaveAttribute(
      'data-movable',
      'true'
    )
    expect(screen.getByRole('button', { name: /Inspection/ })).not.toHaveAttribute('data-movable')
    // Before 08:00: the Earlier strip.
    expect(screen.getByRole('rowheader', { name: 'Earlier' })).toBeInTheDocument()
    expect(document.querySelector('line')).not.toBeNull()
  })

  it('moves an open task from the keyboard, and offers nothing for a derived event', async () => {
    const onReschedule = vi.fn()
    render(
      <WeekCalendar
        monday={MONDAY}
        items={items}
        now={at('2026-12-09T11:07')}
        onReschedule={onReschedule}
      />
    )
    expect(screen.queryByRole('button', { name: 'Move Inspection to…' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Move Call the client to…' }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Day' }), '3')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Time' }), '12')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(onReschedule).toHaveBeenCalledWith('t1', 3, 12)
  })

  it('snaps a drag to the 30-minute slot under the pointer', () => {
    const onReschedule = vi.fn()
    render(
      <WeekCalendar
        monday={MONDAY}
        items={items}
        now={at('2026-12-09T11:07')}
        onReschedule={onReschedule}
      />
    )
    const cols = document.querySelectorAll<HTMLElement>('[data-day]')
    cols.forEach((c, i) => {
      c.getBoundingClientRect = () => ({
        left: 100 + i * 100,
        right: 199 + i * 100,
        top: 0,
        bottom: 576,
        width: 99,
        height: 576,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      })
    })
    const block = screen.getByRole('button', { name: /^Call the client/ })
    fireEvent.pointerDown(block, { clientX: 150, clientY: 70 })
    // Thursday column (index 3), y 205 → slot 6 (11:00).
    fireEvent.pointerUp(block, { clientX: 450, clientY: 205 })
    expect(onReschedule).toHaveBeenCalledWith('t1', 3, 6)
    const derived = screen.getByRole('button', { name: /Inspection/ })
    fireEvent.pointerDown(derived, { clientX: 250, clientY: 40 })
    fireEvent.pointerUp(derived, { clientX: 450, clientY: 205 })
    expect(onReschedule).toHaveBeenCalledTimes(1)
  })
})
