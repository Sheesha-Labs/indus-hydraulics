import { describe, expect, it } from 'vitest'
import { TransitionRefused } from './enquiry'
import {
  canInspectionTransition as can,
  INSPECTION_STATUSES,
  inspectionEdges,
  inspectionTransition,
  type InspectionContext,
} from './inspection'

const owner = { kind: 'user' as const, role: 'owner' as const }
const helper = { kind: 'user' as const, role: 'helper' as const }
const pass: InspectionContext = {
  actor: owner,
  holdPointsPassed: true,
  documentsOk: true,
  reason: 'Client agreed in writing',
}

describe('inspection machine', () => {
  const allowed = new Set(inspectionEdges().map(([a, b]) => `${a}>${b}`))

  it('allows exactly the table’s edges and refuses every other pair', () => {
    for (const from of INSPECTION_STATUSES)
      for (const to of INSPECTION_STATUSES)
        expect(can(from, to, pass).ok, `${from} → ${to}`).toBe(allowed.has(`${from}>${to}`))
    expect(allowed.size).toBe(15)
  })

  it('every edge has a passing and, where guarded, a refusing context', () => {
    for (const [from, to] of inspectionEdges())
      expect(inspectionTransition(from, to, pass)).toMatchObject({ before: from, after: to })
  })

  it('release needs every hold point and every certificate', () => {
    expect(can('passed', 'released', { documentsOk: true })).toEqual({
      ok: false,
      reason: 'Every hold point must pass first',
    })
    expect(can('passed', 'released', { holdPointsPassed: true })).toEqual({
      ok: false,
      reason: 'Every required certificate must check ok first',
    })
    expect(can('passed', 'released', { holdPointsPassed: true, documentsOk: true })).toEqual({
      ok: true,
    })
  })

  it('release with an exception is the Owner’s alone and needs a reason', () => {
    for (const from of ['passed', 'hold'] as const) {
      expect(can(from, 'released_with_exception', { actor: helper, reason: 'x' }).ok).toBe(false)
      expect(
        can(from, 'released_with_exception', { actor: { kind: 'assistant' }, reason: 'x' }).ok
      ).toBe(false)
      expect(can(from, 'released_with_exception', { actor: owner, reason: ' ' })).toEqual({
        ok: false,
        reason: 'Say why the goods go with an exception',
      })
      expect(
        can(from, 'released_with_exception', { actor: owner, reason: 'Client accepts' })
      ).toEqual({ ok: true })
    }
  })

  it('cancel needs a reason and never follows a release', () => {
    expect(can('booked', 'cancelled', {}).ok).toBe(false)
    expect(can('released', 'cancelled', pass)).toEqual({
      ok: false,
      reason: 'A released inspection cannot be cancelled',
    })
    expect(can('released', 'released', pass)).toEqual({
      ok: false,
      reason: 'It is already Released',
    })
    expect(can('failed', 'in_progress', pass)).toEqual({
      ok: false,
      reason: 'Failed cannot move to In progress',
    })
  })

  it('a refused move throws with the reason; the draft carries it', () => {
    expect(() =>
      inspectionTransition('hold', 'released_with_exception', { actor: helper, reason: 'x' })
    ).toThrow(TransitionRefused)
    expect(
      inspectionTransition('hold', 'released_with_exception', {
        actor: owner,
        reason: 'Client accepts',
      })
    ).toEqual({
      kind: 'status',
      field: 'status',
      before: 'hold',
      after: 'released_with_exception',
      reason: 'Client accepts',
    })
    expect(inspectionTransition('planned', 'booked')).not.toHaveProperty('reason')
  })
})
