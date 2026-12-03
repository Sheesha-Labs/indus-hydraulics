import { describe, expect, it } from 'vitest'
import { TransitionRefused } from './enquiry'
import { SUPPLIER_PO_STATUSES, type SupplierPoStatus } from './labels'
import {
  canSupplierPoTransition as can,
  supplierPoEdges,
  supplierPoTransition,
  type SupplierPoContext,
} from './supplier-po'

const owner = { kind: 'user' as const, role: 'owner' as const }
/** A context that satisfies every guard for the edge. */
const pass = (from: SupplierPoStatus, to: SupplierPoStatus): SupplierPoContext => ({
  actor: owner,
  numberAllocated: true,
  withinUndo: true,
  holdUntilClientAdvance: false,
  matchedDocument: true,
  inspectionRequired: to === 'inspected' || (from === 'inspected' && to === 'shipped'),
  reason: 'Replaced by a new PO',
  orderStage: 'production',
})

describe('supplier PO machine', () => {
  const allowed = new Set(supplierPoEdges().map(([a, b]) => `${a}>${b}`))

  it('allows exactly the table’s edges and refuses every other pair', () => {
    for (const from of SUPPLIER_PO_STATUSES)
      for (const to of SUPPLIER_PO_STATUSES) {
        const r = can(from, to, pass(from, to))
        expect(r.ok, `${from} → ${to}`).toBe(allowed.has(`${from}>${to}`))
      }
    expect(allowed.size).toBe(21)
  })

  it('the Owner alone approves, with the number allocated', () => {
    expect(can('awaiting_approval', 'approved', { actor: owner })).toEqual({ ok: true })
    for (const actor of [
      { kind: 'assistant' as const },
      { kind: 'user' as const, role: 'helper' as const },
      { kind: 'system' as const },
    ])
      expect(can('awaiting_approval', 'approved', { actor })).toEqual({
        ok: false,
        reason: 'Only the Owner approves a supplier PO',
      })
    expect(can('awaiting_approval', 'approved', {})).toMatchObject({ ok: false })
    expect(can('awaiting_approval', 'approved', { actor: owner, numberAllocated: false })).toEqual({
      ok: false,
      reason: 'The PO number was not allocated',
    })
  })

  it('a held PO is sent only after the client’s advance', () => {
    for (const orderStage of ['confirmed', 'advance'] as const)
      expect(can('approved', 'sent', { holdUntilClientAdvance: true, orderStage }).ok).toBe(false)
    expect(can('approved', 'sent', { holdUntilClientAdvance: true }).ok).toBe(false)
    expect(
      can('approved', 'sent', { holdUntilClientAdvance: true, orderStage: 'production' }).ok
    ).toBe(true)
    expect(
      can('approved', 'sent', { holdUntilClientAdvance: false, orderStage: 'advance' }).ok
    ).toBe(true)
  })

  it('undo only inside the window; acknowledged only with a matched document', () => {
    expect(can('approved', 'draft', { withinUndo: false })).toEqual({
      ok: false,
      reason: 'The undo window has closed',
    })
    expect(can('sent', 'acknowledged', {})).toEqual({
      ok: false,
      reason: 'Match the supplier’s acknowledgement first',
    })
  })

  it('inspection only when required, and required inspection before shipping', () => {
    expect(can('ready', 'inspected', { inspectionRequired: false }).ok).toBe(false)
    expect(can('ready', 'shipped', { inspectionRequired: true })).toEqual({
      ok: false,
      reason: 'Inspect the goods first',
    })
    expect(can('ready', 'shipped', {}).ok).toBe(true)
  })

  it('cancelling needs a reason and is refused after shipping', () => {
    expect(can('sent', 'cancelled', { reason: '  ' })).toEqual({
      ok: false,
      reason: 'Say why the PO is cancelled',
    })
    expect(can('shipped', 'cancelled', { reason: 'x' })).toEqual({
      ok: false,
      reason: 'A PO cannot be cancelled once the goods have shipped',
    })
    expect(can('draft', 'draft')).toEqual({ ok: false, reason: 'It is already Draft' })
    expect(can('draft', 'sent')).toEqual({ ok: false, reason: 'Draft cannot move to Sent' })
  })

  it('returns the activity draft, or throws TransitionRefused', () => {
    expect(supplierPoTransition('draft', 'cancelled', { reason: 'Client cancelled' })).toEqual({
      kind: 'status',
      field: 'status',
      before: 'draft',
      after: 'cancelled',
      reason: 'Client cancelled',
    })
    expect(supplierPoTransition('draft', 'awaiting_approval')).toEqual({
      kind: 'status',
      field: 'status',
      before: 'draft',
      after: 'awaiting_approval',
    })
    expect(() => supplierPoTransition('draft', 'closed')).toThrow(TransitionRefused)
  })
})
