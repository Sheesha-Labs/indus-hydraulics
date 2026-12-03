import { describe, expect, it } from 'vitest'
import { TransitionRefused } from './enquiry'
import { ORDER_STAGES } from './labels'
import {
  canOrderTransition,
  orderEdges,
  orderTransition,
  type OrderTransitionContext,
} from './order'

/**
 * 100% transition coverage (10-architecture §4.4): every (from, to) pair under every combination of the four
 * flags is compared with this independent statement of §5.2.
 */
type Stage = (typeof ORDER_STAGES)[number]

function expected(from: Stage, to: Stage, c: Required<OrderTransitionContext>): boolean {
  if (from === to) return false
  switch (`${from}>${to}`) {
    case 'confirmed>advance':
      return c.hasAdvance
    case 'confirmed>production':
      return !c.hasAdvance
    case 'advance>production':
      return true
    case 'production>inspection':
      return c.needsInspection
    case 'inspection>production':
      return true
    case 'inspection>freight':
      return !c.isCollection
    case 'production>freight':
      return !c.isCollection && !c.needsInspection
    case 'freight>shipped':
      return c.allShipped
    case 'production>delivered':
    case 'inspection>delivered':
      return c.isCollection
    case 'shipped>delivered':
    case 'delivered>invoiced':
    case 'invoiced>paid':
    case 'paid>closed':
      return true
  }
  if (to === 'cancelled')
    return ['confirmed', 'advance', 'production', 'inspection', 'freight'].includes(from)
  return false
}

const FLAGS: Array<Required<OrderTransitionContext>> = []
for (let m = 0; m < 16; m++)
  FLAGS.push({
    hasAdvance: !!(m & 1),
    needsInspection: !!(m & 2),
    isCollection: !!(m & 4),
    allShipped: !!(m & 8),
  })

describe('order state machine', () => {
  it('matches §5.2 for every pair under every flag combination', () => {
    let checked = 0
    for (const c of FLAGS)
      for (const from of ORDER_STAGES)
        for (const to of ORDER_STAGES) {
          const got = canOrderTransition(from, to, c)
          expect([from, to, c, got.ok]).toEqual([from, to, c, expected(from, to, c)])
          if (!got.ok) expect(got.reason.length).toBeGreaterThan(5)
          checked += 1
        }
    expect(checked).toBe(16 * ORDER_STAGES.length * ORDER_STAGES.length)
  })

  it('lists the edges of the table', () => {
    expect(orderEdges()).toHaveLength(19)
    expect(orderEdges()).toContainEqual(['freight', 'cancelled'])
    expect(orderEdges()).not.toContainEqual(['shipped', 'cancelled'])
  })

  it('says why, in words', () => {
    expect(canOrderTransition('confirmed', 'confirmed')).toEqual({
      ok: false,
      reason: 'It is already Confirmed',
    })
    expect(canOrderTransition('shipped', 'cancelled')).toEqual({
      ok: false,
      reason: 'An order cannot be cancelled once it has shipped',
    })
    expect(canOrderTransition('confirmed', 'production', { hasAdvance: true })).toEqual({
      ok: false,
      reason: 'Receive the advance first',
    })
    expect(canOrderTransition('closed', 'paid')).toEqual({
      ok: false,
      reason: 'Closed cannot move to Paid',
    })
    expect(canOrderTransition('freight', 'shipped')).toEqual({ ok: true })
  })

  it('drafts the activity event, or refuses', () => {
    expect(orderTransition('paid', 'closed', {}, 'all settled')).toEqual({
      kind: 'status',
      field: 'stage',
      before: 'paid',
      after: 'closed',
      reason: 'all settled',
    })
    expect(orderTransition('shipped', 'delivered')).toEqual({
      kind: 'status',
      field: 'stage',
      before: 'shipped',
      after: 'delivered',
    })
    expect(() => orderTransition('closed', 'paid')).toThrow(TransitionRefused)
  })
})
