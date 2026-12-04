import { describe, expect, it } from 'vitest'
import { TIP_FALLBACK, TIP_KEYS, isTipKey, tipRuns, tipSlug, tipText } from './tip-keys'

describe('guided tips (S35-T03)', () => {
  it('five tips, each with fallback copy', () => {
    expect(TIP_KEYS).toHaveLength(5)
    for (const k of TIP_KEYS) expect(TIP_FALLBACK[k].length).toBeGreaterThan(20)
    expect(tipSlug('why_link')).toBe('tip.why_link')
    expect(isTipKey('undo_toast')).toBe(true)
    expect(isTipKey('nope')).toBe(false)
  })

  it('fills the undo window and prefers the Owner’s copy', () => {
    expect(tipText('undo_toast', null, { undo_minutes: 5 })).toMatch(
      /^\*\*Undo\*\* works for 5 minutes\./
    )
    expect(
      tipText('undo_toast', { body: 'Undo for {undo_minutes} min.' }, { undo_minutes: 3 })
    ).toBe('Undo for 3 min.')
    expect(tipText('undo_toast', { body: 'Keep {other}.' }, {})).toBe('Keep {other}.')
  })

  it('splits bold control names into runs', () => {
    expect(tipRuns('A **B** c **D**')).toEqual([
      { text: 'A ', bold: false },
      { text: 'B', bold: true },
      { text: ' c ', bold: false },
      { text: 'D', bold: true },
    ])
  })
})
