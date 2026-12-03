import { describe, expect, it } from 'vitest'
import {
  CUTOVER_STEPS,
  cutoverState,
  cutoverTransitionError,
  evidenceError,
  signoffError,
  signoffState,
} from './steps'

const row = (
  key: string,
  status: 'todo' | 'in_progress' | 'done' | 'rolled_back',
  o = false,
  s: string | null = null
) => ({
  key,
  ownerOnly: o,
  status,
  signedOffAt: s,
})

describe('cutover steps', () => {
  it('moves forward only', () => {
    expect(cutoverTransitionError('todo', 'in_progress')).toBeNull()
    expect(cutoverTransitionError('todo', 'done')).toBeNull()
    expect(cutoverTransitionError('in_progress', 'done')).toBeNull()
    expect(cutoverTransitionError('rolled_back', 'in_progress')).toBeNull()
    expect(cutoverTransitionError('done', 'in_progress')).toMatch(/cannot go back/)
    expect(cutoverTransitionError('done', 'done')).toMatch(/already done/)
    expect(cutoverTransitionError('skipped', 'done')).toMatch(/skipped/)
  })

  it('needs evidence to mark done', () => {
    expect(evidenceError(null)).toMatch(/note or a link/)
    expect(evidenceError({ note: 'ok' })).toMatch(/note or a link/)
    expect(evidenceError({ note: 'Test received 08:30' })).toBeNull()
    expect(
      evidenceError({ links: [{ label: 'Import summary', href: '/history-import/summary' }] })
    ).toBeNull()
  })

  it('lets only the Owner sign off a done ownerOnly step, once', () => {
    expect(signoffError(row('numbering', 'done', true), 'helper')).toMatch(/Only the Owner/)
    expect(signoffError(row('coverage', 'done', false), 'owner')).toMatch(/no sign-off/)
    expect(signoffError(row('numbering', 'in_progress', true), 'owner')).toMatch(
      /Mark the step done/
    )
    expect(signoffError(row('numbering', 'done', true, '2026-12-03'), 'owner')).toMatch(/already/)
    expect(signoffError(row('numbering', 'done', true), 'owner')).toBeNull()
    expect(signoffState(row('numbering', 'done', true))).toBe('awaiting')
    expect(signoffState(row('numbering', 'done', true, '2026-12-03'))).toBe('signed')
    expect(signoffState(row('coverage', 'done'))).toBe('not_required')
  })

  it('derives the header chip', () => {
    const all = CUTOVER_STEPS.map((k) =>
      row(k, 'done', k === 'numbering' || k === 'admin_screens', '2026-12-03')
    )
    expect(cutoverState(all, 'ops')).toEqual({ kind: 'switched' })
    expect(cutoverState(all, 'both')).toEqual({ kind: 'in_progress', done: 7, total: 7 })
    const awaiting = all.map((r) => (r.key === 'admin_screens' ? { ...r, signedOffAt: null } : r))
    expect(cutoverState(awaiting, 'ops')).toEqual({ kind: 'in_progress', done: 6, total: 7 })
    const rolled = all.map((r) =>
      r.key === 'intake_switch' ? { ...r, status: 'rolled_back' as const } : r
    )
    expect(cutoverState(rolled, 'admin')).toEqual({ kind: 'rolled_back' })
    expect(
      cutoverState(
        CUTOVER_STEPS.map((k) => row(k, 'todo')),
        'both'
      )
    ).toEqual({ kind: 'in_progress', done: 0, total: 7 })
  })
})
