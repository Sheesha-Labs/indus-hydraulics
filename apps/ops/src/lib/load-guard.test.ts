import { describe, expect, it } from 'vitest'
import { assertReadOnlyName, MutatingControlError } from '../../load/guard'

describe('load click guard (S37-T02)', () => {
  it('refuses mutating controls', () => {
    for (const n of [
      'Approve',
      'Send',
      'Save',
      'Delete',
      'Pay',
      'Merge',
      'approve and send',
      ' Save changes',
      '',
    ])
      expect(() => assertReadOnlyName(n)).toThrow(MutatingControlError)
  })
  it('allows navigation', () => {
    for (const n of ['Today', 'Review', 'Open', 'Lines', 'Next page', 'Suppliers', 'Search'])
      expect(() => assertReadOnlyName(n)).not.toThrow()
  })
})

describe('mail burst guard (S37-T02)', () => {
  it('writes only to an Indus mailbox, at most 50 messages', async () => {
    const { burstRefusal } = await import('../../load/burst-guard')
    const indusMailboxes = ['sales@example.test', 'purchase@example.test']
    expect(burstRefusal({ to: 'purchase@example.test', count: 30, indusMailboxes })).toBeNull()
    expect(burstRefusal({ to: 'someone@example.com', count: 30, indusMailboxes })).toMatch(
      /Indus mailboxes/
    )
    expect(burstRefusal({ to: 'sales@example.test', count: 500, indusMailboxes })).toMatch(/1–50/)
  })
})
