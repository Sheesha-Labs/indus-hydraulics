import { describe, expect, it } from 'vitest'
import { gradeMismatch, matchLine, matchTerms, paymentGate } from './matching'

const po = (o: Partial<Parameters<typeof matchLine>[0]> = {}) => ({
  position: 1,
  description: 'Gate valve 2 inch CL300, Stellite 6 facing',
  qty: 8,
  unitPrice: 1240,
  readyDate: '2027-01-20',
  ...o,
})

describe('supplier order matching', () => {
  it('a different facing grade is a mismatch; the same grade in other words is not', () => {
    expect(gradeMismatch('Stellite 6 facing', 'facing Stellite 12')).toEqual({
      expected: 'stellite6',
      found: 'stellite12',
    })
    expect(gradeMismatch('Gate valve CL300 WCB', 'gate valve class 300 body WCB cl 300')).toBeNull()
    expect(
      matchLine(po(), {
        position: 1,
        description: 'Gate valve 2" CL300 Stellite 12',
        qty: 8,
        unitPrice: 1240,
        readyDate: null,
      }).tone
    ).toBe('mismatch')
  })

  it('quantity exact, price to 2 dp with its amount, a later ready date known or to check', () => {
    const r = matchLine(po(), {
      position: 1,
      description: null,
      qty: 7,
      unitPrice: 1250,
      readyDate: '2027-02-03',
    })
    expect(r.issues.map((i) => [i.field, i.tone])).toEqual([
      ['qty', 'mismatch'],
      ['unit_price', 'mismatch'],
      ['ready_date', 'check'],
    ])
    expect(r.issues[1]!.amountDelta).toBe(70)
    expect(
      matchLine(
        po(),
        { position: 1, description: null, qty: 8, unitPrice: 1240, readyDate: '2027-02-03' },
        new Set([1])
      ).tone
    ).toBe('known_change')
    expect(
      matchLine(po(), {
        position: 1,
        description: null,
        qty: 8,
        unitPrice: 1240.001,
        readyDate: null,
      }).tone
    ).toBe('in_balance')
    expect(matchLine(po(), null).tone).toBe('missing')
  })

  it('an Incoterm that differs and a packing charge our PO does not carry', () => {
    const t = matchTerms(
      { incoterm: 'FCA Genoa', charges: {} },
      { incoterm: 'EXW works', charges: { packing: 480, freight: 0 } }
    )
    expect(t.map((i) => [i.chainCell, i.found, i.amountDelta])).toEqual([
      ['terms:incoterm', 'EXW works', null],
      ['charge:packing', 'packing 480.00', 480],
    ])
    expect(
      matchTerms(
        { incoterm: 'FCA Genoa', charges: { packing: 480 } },
        { incoterm: 'FCA', charges: { packing: 480 } }
      )
    ).toEqual([])
  })

  it('the payment gate opens only when every line and charge is matched, accepted or resolved', () => {
    const lines = [
      { position: 1, issues: [{ chainCell: 'line:1:description', tone: 'mismatch' as const }] },
      { position: 2, issues: [] },
      { position: 4, issues: [{ chainCell: 'line:4:ready_date', tone: 'known_change' as const }] },
    ]
    const charges = [{ chainCell: 'charge:packing' }]
    const status = new Map<string, 'open' | 'in_query' | 'resolved' | 'accepted'>([
      ['charge:packing', 'resolved'],
      ['line:1:description', 'in_query'],
    ])
    expect(paymentGate(lines, charges, status)).toEqual({
      open: false,
      linesMatched: 2,
      linesTotal: 3,
      chargesMatched: 1,
      chargesTotal: 1,
    })
    status.set('line:1:description', 'accepted')
    expect(paymentGate(lines, charges, status).open).toBe(true)
  })
})
