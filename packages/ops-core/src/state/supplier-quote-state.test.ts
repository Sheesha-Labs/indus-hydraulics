import { describe, expect, it } from 'vitest'
import {
  canAutoConfirm,
  canTransitionSupplierQuote,
  supplierQuoteEdges,
  transitionSupplierQuote,
  type SupplierQuoteStatus,
} from './supplier-quote-state'
import { SUPPLIER_QUOTE_STATUSES } from './labels'

/** S15-T03 · the supplier quote machine (06-map-schema §9.4): every one of the 6 × 6 pairs, and every guard. */
const ALLOWED: Record<SupplierQuoteStatus, SupplierQuoteStatus[]> = {
  capturing: ['confirmed', 'needs_review', 'duplicate', 'rejected'],
  needs_review: ['confirmed', 'rejected', 'superseded'],
  confirmed: ['superseded'],
  superseded: [],
  rejected: [],
  duplicate: [],
}
const OPEN = {
  noFlags: true,
  allSure: true,
  levelAllowsAuto: true,
  actorIsPerson: true,
  exceptionsResolved: true,
}

describe('supplier quote machine', () => {
  for (const from of SUPPLIER_QUOTE_STATUSES)
    for (const to of SUPPLIER_QUOTE_STATUSES)
      it(`${from} → ${to}`, () => {
        expect(canTransitionSupplierQuote(from, to, OPEN).ok).toBe(ALLOWED[from].includes(to))
      })

  it('lists exactly the allowed edges', () => {
    expect(supplierQuoteEdges().length).toBe(Object.values(ALLOWED).flat().length)
  })

  it('auto-confirms only with no flags, all Sure and a level that allows it', () => {
    expect(canAutoConfirm({ noFlags: true, allSure: true, levelAllowsAuto: true })).toBe(true)
    expect(canAutoConfirm({ noFlags: false, allSure: true, levelAllowsAuto: true })).toBe(false)
    expect(canAutoConfirm({ noFlags: true, allSure: false, levelAllowsAuto: true })).toBe(false)
    expect(canAutoConfirm({ noFlags: true, allSure: true, levelAllowsAuto: false })).toBe(false)
  })

  it('a person confirms a capture or a reviewed quote only with every exception resolved', () => {
    expect(
      canTransitionSupplierQuote('capturing', 'confirmed', {
        actorIsPerson: true,
        exceptionsResolved: false,
      })
    ).toEqual({ ok: false, reason: 'Exceptions are still open' })
    expect(canTransitionSupplierQuote('capturing', 'confirmed', { actorIsPerson: true })).toEqual({
      ok: true,
    })
    expect(
      canTransitionSupplierQuote('needs_review', 'confirmed', { actorIsPerson: false })
    ).toMatchObject({ ok: false })
    expect(
      canTransitionSupplierQuote('needs_review', 'confirmed', {
        actorIsPerson: true,
        exceptionsResolved: false,
      })
    ).toMatchObject({ ok: false })
  })

  it('refusals name the reason and the same-state case', () => {
    expect(canTransitionSupplierQuote('confirmed', 'confirmed')).toEqual({
      ok: false,
      reason: 'It is already Confirmed',
    })
    expect(() => transitionSupplierQuote('superseded', 'confirmed')).toThrow()
    expect(transitionSupplierQuote('capturing', 'needs_review')).toEqual({
      kind: 'status',
      field: 'status',
      before: 'capturing',
      after: 'needs_review',
    })
  })
})
