import { describe, expect, it } from 'vitest'
import {
  CALLBACK_STATUSES,
  callbackEdges,
  canTransitionCallback,
  statusForOutcome,
  transitionCallback,
  type CallbackStatusValue,
  type CallbackTransitionContext,
} from './callback-state'
import { TransitionRefused } from './enquiry'

const EXPECTED: Record<string, CallbackTransitionContext> = {
  'new>calling': {},
  'no_answer>calling': {},
  'new>called': {},
  'calling>called': {},
  'no_answer>called': {},
  'new>no_answer': {},
  'calling>no_answer': {},
  'no_answer>no_answer': {},
  'called>converted_lead': { leadId: 'l' },
  'called>converted_enquiry': { enquiryId: 'e' },
  'new>merged': { enquiryId: 'e' },
  'new>spam': {},
  'calling>spam': {},
  'no_answer>spam': {},
  'new>closed': {},
  'calling>closed': {},
  'called>closed': {},
  'no_answer>closed': {},
}
const ALL: CallbackTransitionContext = { leadId: 'l', enquiryId: 'e' }

describe('call-back machine', () => {
  const pairs = CALLBACK_STATUSES.flatMap((f) => CALLBACK_STATUSES.map((t) => [f, t] as const))

  it('covers all 81 pairs: the allowed set equals the table', () => {
    expect(pairs).toHaveLength(81)
    const allowed = pairs
      .filter(([f, t]) => canTransitionCallback(f, t, ALL).ok)
      .map(([f, t]) => `${f}>${t}`)
    expect(allowed.sort()).toEqual(Object.keys(EXPECTED).sort())
    expect(
      callbackEdges()
        .map(([f, t]) => `${f}>${t}`)
        .sort()
    ).toEqual(Object.keys(EXPECTED).sort())
  })

  it.each(Object.entries(EXPECTED))('%s is allowed', (edge, ctx) => {
    const [f, t] = edge.split('>') as [CallbackStatusValue, CallbackStatusValue]
    expect(transitionCallback(f, t, ctx)).toEqual({
      kind: 'status',
      field: 'status',
      before: f,
      after: t,
    })
  })

  it('every other pair is refused with a reason', () => {
    for (const [f, t] of pairs) {
      if (EXPECTED[`${f}>${t}`]) continue
      const c = canTransitionCallback(f, t, ALL)
      expect(c.ok).toBe(false)
      expect(() => transitionCallback(f, t, ALL)).toThrow(TransitionRefused)
    }
  })

  it('guards: a conversion needs its record', () => {
    expect(canTransitionCallback('called', 'converted_lead')).toEqual({
      ok: false,
      reason: 'Choose the lead',
    })
    expect(canTransitionCallback('called', 'converted_enquiry')).toEqual({
      ok: false,
      reason: 'Choose the enquiry',
    })
    expect(canTransitionCallback('new', 'merged')).toEqual({
      ok: false,
      reason: 'Merged into which enquiry?',
    })
  })

  it('terminal states say so', () => {
    expect(canTransitionCallback('spam', 'new')).toEqual({
      ok: false,
      reason: 'This call-back is spam already',
    })
    expect(canTransitionCallback('converted_lead', 'closed')).toEqual({
      ok: false,
      reason: 'This call-back is lead already',
    })
  })

  it('an outcome maps to its status', () => {
    expect(statusForOutcome('spoke')).toBe('called')
    expect(statusForOutcome('no_answer')).toBe('no_answer')
    expect(statusForOutcome('wrong_number')).toBe('closed')
    expect(statusForOutcome('spam')).toBe('spam')
  })
})
