import { describe, expect, it } from 'vitest'
import { TransitionRefused } from './enquiry'
import {
  TENDER_STATUSES,
  canTransitionTender,
  tenderEdges,
  transitionTender,
  type TenderStatusValue,
  type TenderTransitionContext,
} from './tender-state'

const EXPECTED: Record<string, TenderTransitionContext> = {
  'preparing>submitted': {},
  'preparing>missed': { closingPassed: true },
  'submitted>under_evaluation': {},
  'clarification_requested>under_evaluation': {},
  'submitted>clarification_requested': {},
  'under_evaluation>clarification_requested': {},
  'submitted>awarded': {},
  'under_evaluation>awarded': {},
  'clarification_requested>awarded': {},
  'submitted>not_awarded': {},
  'under_evaluation>not_awarded': {},
  'clarification_requested>not_awarded': {},
  'preparing>withdrawn': { reason: 'Buyer cancelled' },
  'submitted>withdrawn': { reason: 'Buyer cancelled' },
  'under_evaluation>withdrawn': { reason: 'Buyer cancelled' },
  'clarification_requested>withdrawn': { reason: 'Buyer cancelled' },
}
const ALL: TenderTransitionContext = { closingPassed: true, reason: 'Buyer cancelled' }

describe('tender machine', () => {
  const pairs = TENDER_STATUSES.flatMap((f) => TENDER_STATUSES.map((t) => [f, t] as const))

  it('covers all 64 pairs: the allowed set equals the table', () => {
    expect(pairs).toHaveLength(64)
    const allowed = pairs
      .filter(([f, t]) => canTransitionTender(f, t, ALL).ok)
      .map(([f, t]) => `${f}>${t}`)
    expect(allowed.sort()).toEqual(Object.keys(EXPECTED).sort())
    expect(
      tenderEdges()
        .map(([f, t]) => `${f}>${t}`)
        .sort()
    ).toEqual(Object.keys(EXPECTED).sort())
  })

  it.each(Object.entries(EXPECTED))('%s is allowed and returns the activity draft', (edge, ctx) => {
    const [f, t] = edge.split('>') as [TenderStatusValue, TenderStatusValue]
    expect(transitionTender(f, t, ctx)).toMatchObject({
      kind: 'status',
      field: 'status',
      before: f,
      after: t,
    })
  })

  it('refuses every other pair with a reason', () => {
    for (const [f, t] of pairs) {
      if (`${f}>${t}` in EXPECTED) continue
      const c = canTransitionTender(f, t, ALL)
      expect(c.ok).toBe(false)
      expect(() => transitionTender(f, t, ALL)).toThrow(TransitionRefused)
    }
  })

  it('guards: missed needs the closing to have passed; withdrawn needs a reason', () => {
    expect(canTransitionTender('preparing', 'missed')).toEqual({
      ok: false,
      reason: 'The closing time has not passed yet',
    })
    expect(canTransitionTender('submitted', 'withdrawn', { reason: '  ' })).toEqual({
      ok: false,
      reason: 'Say why the tender is withdrawn',
    })
    expect(canTransitionTender('awarded', 'withdrawn', ALL)).toEqual({
      ok: false,
      reason: 'This tender is awarded already',
    })
    expect(canTransitionTender('submitted', 'submitted')).toEqual({
      ok: false,
      reason: 'It is already Submitted',
    })
    expect(transitionTender('preparing', 'withdrawn', { reason: 'Scope changed' }).reason).toBe(
      'Scope changed'
    )
  })
})
