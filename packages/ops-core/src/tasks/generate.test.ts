import { describe, expect, it } from 'vitest'
import { autoAllowed, kindOfSourceKey, sourceKeys } from './generate'

describe('generated tasks', () => {
  it('builds deterministic source keys and reads them back', () => {
    expect(sourceKeys.chase('r1', 3)).toBe('chase:r1:3')
    expect(sourceKeys.callback('c1')).toBe('callback:c1')
    expect(sourceKeys.paymentFollowUp('i1', 'call')).toBe('payfollow:i1:call')
    expect(kindOfSourceKey(sourceKeys.chase('r1', 'call'))).toBe('chase')
    expect(kindOfSourceKey(sourceKeys.paymentFollowUp('i1', 'call'))).toBe('payment_follow_up')
    expect(kindOfSourceKey('manual:1')).toBeNull()
  })

  it('obeys tasks.auto', () => {
    const off = { supplierChase: false, callback: false, paymentFollowUp: false }
    expect(autoAllowed('chase', off)).toBe(false)
    expect(autoAllowed('callback', off)).toBe(false)
    expect(autoAllowed('payment_follow_up', off)).toBe(false)
    expect(autoAllowed('bid_bond', off)).toBe(true)
    expect(autoAllowed('callback', { ...off, callback: true })).toBe(true)
  })
})
