import { describe, expect, it } from 'vitest'
import { carryCostPerDay, computeOrderProfit, costsBooked } from './order-profit'

describe('computeOrderProfit', () => {
  it('the board shape: 15.4% estimate to 12.5% actual, −2.9 pt', () => {
    const p = computeOrderProfit({
      revenueAed: '100000',
      estimate: { supplier: '78000', freight: '4600', duty: '2000' },
      costs: [
        { kind: 'supplier', actualAed: '78900' },
        { kind: 'freight', actualAed: '6600' },
        { kind: 'duty', actualAed: '2000' },
      ],
    })
    expect(p.marginPct).toEqual({
      estimate: '15.4',
      actual: '12.5',
      deltaPts: '-2.9',
      belowFloor: false,
    })
    expect(p.rows.map((r) => [r.kind, r.variance])).toEqual([
      ['supplier', '900.00'],
      ['freight', '2000.00'],
      ['duty', '0.00'],
    ])
    expect(p.provisional).toBe(false)
    expect(p.grossProfit).toEqual({ estimate: '15400.00', actual: '12500.00' })
  })

  it('an unbooked kind uses its estimate and makes it provisional; an unestimated cost shows; below the floor flags', () => {
    const p = computeOrderProfit({
      revenueAed: '50000',
      estimate: { supplier: '40000', freight: '2000' },
      costs: [
        { kind: 'supplier', actualAed: '43000' },
        { kind: 'storage', actualAed: '500' },
      ],
    })
    expect(p.provisional).toBe(true)
    expect(p.rows.find((r) => r.kind === 'freight')).toEqual({
      kind: 'freight',
      estimate: '2000.00',
      actual: null,
      variance: null,
      booked: false,
    })
    expect(p.rows.find((r) => r.kind === 'storage')).toEqual({
      kind: 'storage',
      estimate: null,
      actual: '500.00',
      variance: null,
      booked: true,
    })
    expect(p.landed.actual).toBe('45500.00')
    expect(p.marginPct.belowFloor).toBe(true)
    expect(computeOrderProfit({ revenueAed: '0', estimate: {}, costs: [] }).marginPct).toEqual({
      estimate: null,
      actual: null,
      deltaPts: null,
      belowFloor: false,
    })
  })
})

describe('carry cost and costs booked', () => {
  it('6% a year on the outstanding, per day', () => {
    expect(carryCostPerDay('160788.60', '6')).toBe('26.43')
  })
  it('the close checklist is complete only when every cost is booked and the client has paid', () => {
    const rows = computeOrderProfit({
      revenueAed: '100',
      estimate: { supplier: '50' },
      costs: [{ kind: 'supplier', actualAed: '50' }],
    }).rows
    expect(costsBooked({ rows, invoicesPaid: false, balanceDue: '2027-03-11' })).toEqual({
      rows: [
        { label: 'supplier booked', done: true },
        { label: 'Client balance due 2027-03-11', done: false },
      ],
      complete: false,
    })
    expect(costsBooked({ rows, invoicesPaid: true, balanceDue: null }).complete).toBe(true)
  })
})
