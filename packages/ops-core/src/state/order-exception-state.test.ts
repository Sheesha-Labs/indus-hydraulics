import { describe, expect, it } from 'vitest'
import { TransitionRefused } from './enquiry'
import {
  canOrderExceptionTransition as can,
  ORDER_EXCEPTION_STATUSES,
  orderExceptionEdges,
  orderExceptionTransition,
} from './order-exception-state'
import { exceptionLabel, kindFromSlug, slugFromKind } from '../exceptions/kinds'
import { marginPct } from '../exceptions/effects'

describe('order exception machine', () => {
  const allowed = new Set(orderExceptionEdges().map(([a, b]) => `${a}>${b}`))
  it('allows exactly the table’s edges', () => {
    for (const from of ORDER_EXCEPTION_STATUSES)
      for (const to of ORDER_EXCEPTION_STATUSES)
        expect(can(from, to, { withinUndo: true, reason: 'x' }).ok, `${from} → ${to}`).toBe(
          allowed.has(`${from}>${to}`)
        )
    expect(allowed.size).toBe(6)
  })
  it('undo needs its window; cancel needs a reason; the draft records it', () => {
    expect(can('decided', 'open')).toEqual({
      ok: false,
      reason: 'The decision can no longer be undone',
    })
    expect(can('open', 'cancelled', { reason: ' ' })).toEqual({
      ok: false,
      reason: 'Say why it is cancelled',
    })
    expect(can('open', 'open')).toEqual({ ok: false, reason: 'It is already open' })
    expect(
      orderExceptionTransition('open', 'cancelled', { reason: 'Raised by mistake' })
    ).toMatchObject({ after: 'cancelled', reason: 'Raised by mistake' })
    expect(orderExceptionTransition('open', 'decided')).not.toHaveProperty('reason')
    expect(() => orderExceptionTransition('resolved', 'open')).toThrow(TransitionRefused)
  })
})

describe('exception kinds and effects', () => {
  it('maps slugs and kinds both ways', () => {
    expect(kindFromSlug('failed-inspection')).toBe('inspection_failure')
    expect(kindFromSlug('nope')).toBeNull()
    expect(slugFromKind('supplier_issue')).toBe('cannot-deliver')
    expect(exceptionLabel('collection')).toBe('Ex-Dubai collection')
  })
  it('margin on sell', () => {
    expect(marginPct('100000', '87500')).toBe('12.5')
    expect(marginPct('0', '1')).toBeNull()
  })
})
