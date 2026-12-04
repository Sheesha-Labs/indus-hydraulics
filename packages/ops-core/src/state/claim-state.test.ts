import { describe, expect, it } from 'vitest'
import { CLAIM_STATUSES, canClaimTransition, claimEdges } from './claim-state'

describe('claim machine', () => {
  it('has exactly its edges (100% transition coverage)', () => {
    const allowed = new Set(claimEdges().map(([a, b]) => `${a}>${b}`))
    expect([...allowed].sort()).toEqual(
      [
        'open>with_back_to_back',
        'open>resolved',
        'with_back_to_back>resolved',
        'open>rejected',
        'with_back_to_back>rejected',
        'open>withdrawn',
      ].sort()
    )
    for (const a of CLAIM_STATUSES)
      for (const b of CLAIM_STATUSES) {
        const ok = canClaimTransition(a, b, { reason: 'r', partiesSettled: true }).ok
        expect(ok).toBe(allowed.has(`${a}>${b}`))
      }
  })
  it('guards resolve, reject and withdraw', () => {
    expect(canClaimTransition('with_back_to_back', 'resolved')).toEqual({
      ok: false,
      reason: 'Record every back-to-back outcome first',
    })
    expect(canClaimTransition('open', 'rejected', { reason: ' ' }).ok).toBe(false)
    expect(canClaimTransition('open', 'withdrawn').ok).toBe(false)
    expect(canClaimTransition('open', 'open').ok).toBe(false)
  })
})
