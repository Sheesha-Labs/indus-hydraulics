import { describe, expect, it } from 'vitest'
import { TransitionRefused } from './enquiry'
import {
  ASSISTANT_MAY_REACH,
  canSupplierPaymentTransition as can,
  supplierPaymentEdges,
  supplierPaymentTransition,
} from './supplier-payment'
import { SUPPLIER_PAYMENT_STATUSES } from './labels'

const owner = { kind: 'user' as const, role: 'owner' as const }
const pass = { actor: owner, bankReference: 'TT-0001', reason: 'Replaced' }

describe('supplier payment machine', () => {
  const allowed = new Set(supplierPaymentEdges().map(([a, b]) => `${a}>${b}`))

  it('allows exactly the table’s edges and refuses every other pair', () => {
    for (const from of SUPPLIER_PAYMENT_STATUSES)
      for (const to of SUPPLIER_PAYMENT_STATUSES)
        expect(can(from, to, pass).ok, `${from} → ${to}`).toBe(allowed.has(`${from}>${to}`))
    expect(allowed.size).toBe(14)
  })

  it('no assistant or system move reaches approved or paid', () => {
    for (const kind of ['assistant', 'system'] as const)
      for (const [from, to] of supplierPaymentEdges()) {
        const ok = can(from, to, { ...pass, actor: { kind } }).ok
        if (ok) expect(ASSISTANT_MAY_REACH.includes(to) || to === 'cancelled').toBe(true)
        if (to === 'approved' || to === 'paid') expect(ok).toBe(false)
      }
  })

  it('only the Owner approves; paid needs a person and a reference or a confirmed Zoho match', () => {
    expect(
      can('ready_for_approval', 'approved', { actor: { kind: 'user', role: 'helper' } })
    ).toEqual({ ok: false, reason: 'Only Krishan approves a supplier payment' })
    expect(can('ready_for_approval', 'approved', { actor: { kind: 'assistant' } })).toEqual({
      ok: false,
      reason: 'Only a person does this, never the Assistant',
    })
    expect(can('approved', 'paid', { actor: owner })).toEqual({
      ok: false,
      reason: 'Enter the bank reference, or confirm the Zoho match',
    })
    expect(
      can('approved', 'paid', { actor: { kind: 'user', role: 'helper' }, zohoMatchConfirmed: true })
    ).toEqual({ ok: true })
    expect(can('draft', 'cancelled', {})).toEqual({
      ok: false,
      reason: 'Say why the payment is cancelled',
    })
    expect(can('paid', 'paid', pass)).toEqual({ ok: false, reason: 'It is already Paid' })
  })

  it('the draft records the move; a refused move throws', () => {
    expect(
      supplierPaymentTransition('approved', 'cancelled', { reason: 'Supplier changed bank' })
    ).toEqual({
      kind: 'status',
      field: 'status',
      before: 'approved',
      after: 'cancelled',
      reason: 'Supplier changed bank',
    })
    expect(supplierPaymentTransition('draft', 'checks_pending')).not.toHaveProperty('reason')
    expect(() => supplierPaymentTransition('paid', 'draft')).toThrow(TransitionRefused)
  })
})
