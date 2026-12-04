import { describe, expect, it } from 'vitest'
import {
  buyerFormatSkeleton,
  effectNote,
  tqDeadlineState,
  tqOriginLabel,
  tqRef,
  TQ_REF,
} from './tq'

describe('technical queries', () => {
  const deadline = new Date('2025-11-13T10:00:00Z')
  it('deadline states', () => {
    expect(tqDeadlineState(null, deadline)).toBe('none')
    expect(tqDeadlineState(deadline, new Date('2025-11-11T10:00:00Z'))).toBe('open')
    expect(tqDeadlineState(deadline, new Date('2025-11-12T12:00:00Z'))).toBe('due_soon')
    expect(tqDeadlineState(deadline, new Date('2025-11-13T10:00:00Z'))).toBe('passed')
  })
  it('the buyer’s frame', () => {
    expect(
      buyerFormatSkeleton({
        tenderRef: 'TND/TEST/001',
        itemNo: 10,
        question: ' Confirm  API 120 is acceptable. ',
      })
    ).toBe('Ref TND/TEST/001, item 10: Confirm API 120 is acceptable.')
    expect(buyerFormatSkeleton({ tenderRef: 'TND/TEST/001', itemNo: null, question: 'x' })).toBe(
      'Ref TND/TEST/001: x'
    )
  })
  it('refs', () => {
    expect([tqRef(1), tqRef(12), tqRef(100)]).toEqual(['TQ-01', 'TQ-12', 'TQ-100'])
    expect(TQ_REF.test('TQ-03')).toBe(true)
    expect(TQ_REF.test('TQ-3')).toBe(false)
  })
  it('origin and effect words', () => {
    expect(tqOriginLabel('supplier', 'Sample Supplier GmbH')).toBe('From Sample Supplier GmbH')
    expect(tqOriginLabel('ours', null)).toBe('Ours')
    expect(effectNote({ specChanged: true, relayedTo: 3 })).toBe(
      'Spec updated; relayed to 3 suppliers'
    )
    expect(effectNote({ equivalentsAllowed: true })).toBe('Equivalents allowed')
    expect(effectNote({})).toBeNull()
  })
})
