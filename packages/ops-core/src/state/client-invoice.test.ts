import { describe, expect, it } from 'vitest'
import { TransitionRefused } from './enquiry'
import { CLIENT_INVOICE_STATUSES } from './labels'
import {
  canClientInvoiceTransition as can,
  clientInvoiceEdges,
  clientInvoiceTransition,
} from './client-invoice'

const owner = { kind: 'user' as const, role: 'owner' as const }
const pass = {
  kind: 'credit_note' as const,
  actor: owner,
  absorbed: true,
  zohoReversal: true,
  reason: 'Client disputes line 2',
}
const passInv = { ...pass, kind: 'tax_invoice' as const }

describe('client invoice machine', () => {
  const allowed = new Set(clientInvoiceEdges().map(([a, b]) => `${a}>${b}`))
  it('allows exactly the table’s edges', () => {
    for (const from of CLIENT_INVOICE_STATUSES)
      for (const to of CLIENT_INVOICE_STATUSES) {
        const ok = can(from, to, passInv).ok || can(from, to, pass).ok
        expect(ok, `${from} → ${to}`).toBe(allowed.has(`${from}>${to}`))
      }
    expect(allowed.size).toBe(21)
  })
  it('a tax invoice is never voided after sending; a credit note only by a Zoho reversal', () => {
    expect(can('sent', 'void', { kind: 'tax_invoice' }).ok).toBe(false)
    expect(can('sent', 'void', { kind: 'credit_note' }).ok).toBe(false)
    expect(can('sent', 'void', { kind: 'credit_note', zohoReversal: true })).toEqual({ ok: true })
    expect(can('sent', 'part_paid', { kind: 'credit_note' }).ok).toBe(false)
  })
  it('absorb and write-off are the Owner’s', () => {
    expect(
      can('short_paid', 'paid', { actor: { kind: 'user', role: 'helper' }, absorbed: true })
    ).toEqual({ ok: false, reason: 'Only Krishan does this' })
    expect(can('short_paid', 'paid', { actor: owner })).toEqual({
      ok: false,
      reason: 'Absorb the difference as bank charges first',
    })
    expect(can('short_paid', 'paid', { actor: { kind: 'system' }, fullyAllocated: true })).toEqual({
      ok: true,
    })
    expect(can('overdue', 'written_off', { actor: owner })).toEqual({
      ok: false,
      reason: 'Say why it is written off',
    })
    expect(can('overdue', 'written_off', { actor: { kind: 'assistant' }, reason: 'x' }).ok).toBe(
      false
    )
    expect(can('sent', 'disputed', { reason: ' ' })).toEqual({
      ok: false,
      reason: 'Say what the client disputes',
    })
    expect(can('paid', 'paid')).toEqual({ ok: false, reason: 'It is already paid' })
    expect(can('paid', 'sent').ok).toBe(false)
  })
  it('the draft records the move; a refused move throws', () => {
    expect(clientInvoiceTransition('sent', 'disputed', { reason: 'Wrong qty' })).toEqual({
      kind: 'status',
      field: 'status',
      before: 'sent',
      after: 'disputed',
      reason: 'Wrong qty',
    })
    expect(clientInvoiceTransition('sent', 'overdue')).not.toHaveProperty('reason')
    expect(() => clientInvoiceTransition('void', 'sent')).toThrow(TransitionRefused)
  })
})
