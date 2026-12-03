import { describe, expect, it } from 'vitest'
import { isNegativeDelta, monthChecks, monthProgress, monthSummary } from './month-close'

describe('monthChecks', () => {
  it('a missing supplier bill shows as its own row; the rest pass', () => {
    const c = monthChecks({
      invoicesIssued: [{ number: 'INDUS/INV100', pushed: true }],
      paymentsReceived: [{ id: 'p', allocated: true }],
      supplierPosDelivered: [
        {
          supplier: 'Example Valve Co',
          poNumber: 'INDUS/PO200',
          orderRef: 'SO-0100',
          billBooked: false,
        },
        {
          supplier: 'Sample Pumps',
          poNumber: 'INDUS/PO201',
          orderRef: 'SO-0100',
          billBooked: true,
        },
      ],
      freightBooked: [{ orderRef: 'SO-0100', forwarderRef: 'Q-1', costBooked: true }],
      exportEvidence: [],
      openMatchIssues: 0,
    })
    expect(c.map((x) => [x.label, x.ok])).toEqual([
      ['All client invoices pushed to Zoho', true],
      ['All payments matched', true],
      ['Supplier invoice missing · Example INDUS/PO200, cost not booked', false],
      ['Freight invoices booked', true],
      ['Export evidence complete', true],
      ['No open supplier matches', true],
    ])
    expect(monthProgress(c)).toEqual({ done: 5, total: 6 })
  })
  it('every gap kind fails with its detail', () => {
    const c = monthChecks({
      invoicesIssued: [{ number: 'INDUS/INV1', pushed: false }],
      paymentsReceived: [{ id: 'p', allocated: false }],
      supplierPosDelivered: [],
      freightBooked: [{ orderRef: 'SO-1', forwarderRef: null, costBooked: false }],
      exportEvidence: [{ orderRef: 'SO-2', complete: false }],
      openMatchIssues: 2,
    })
    expect(c.filter((x) => !x.ok).map((x) => x.detail ?? x.label)).toEqual([
      'INDUS/INV1',
      '1 not matched to an invoice',
      'Freight invoice missing · SO-1',
      'SO-2',
      '2 open',
    ])
    expect(c.find((x) => x.key === 'bills')?.ok).toBe(true)
  })
})

describe('monthSummary', () => {
  it('revenue-weighted margins and deltas per order', () => {
    const s = monthSummary(
      [
        { ref: 'SO-1', revenueAed: '100000', estimatePct: '15.4', actualPct: '12.5' },
        { ref: 'SO-2', revenueAed: '50000', estimatePct: '20', actualPct: null },
      ],
      '-1250'
    )
    expect(s).toMatchObject({
      ordersDelivered: 2,
      revenueAed: '150000.00',
      marginActual: '12.5',
      marginEstimate: '16.9',
      fxGainLossAed: '-1250.00',
    })
    expect(s.perOrder).toEqual([
      { ref: 'SO-1', estimatePct: '15.4', actualPct: '12.5', deltaPts: '-2.9' },
      { ref: 'SO-2', estimatePct: '20.0', actualPct: null, deltaPts: null },
    ])
    expect(isNegativeDelta('-2.9')).toBe(true)
    expect(isNegativeDelta(null)).toBe(false)
    expect(monthSummary([]).marginActual).toBeNull()
  })
})
