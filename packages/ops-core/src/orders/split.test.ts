import { describe, expect, it } from 'vitest'
import {
  partialShipmentAllowed,
  proposeSplitScenarios,
  readPartialTerm,
  splitDocumentPlan,
} from './split'

const line = (n: number, ready: string | null) => ({
  id: `l${n}`,
  lineNo: n,
  description: `Line ${n}`,
  supplier: 'Example Valve Co',
  qty: 2,
  readyDate: ready,
})
const lines = [1, 2, 3, 4, 5].map((n) => line(n, '2026-12-20')).concat(line(6, '2027-01-25'))

describe('proposeSplitScenarios', () => {
  it('the board’s shape: A five lines, B one; +USD 2,150 freight, −1.0 pt margin', () => {
    const r = proposeSplitScenarios({
      lines,
      transitDays: 25,
      freightUsd: 4300,
      extraShipmentUsd: 2150,
      requiredDeliveryDate: '2027-01-20',
      revenueUsd: 215000,
    })
    expect(r.together).toEqual({
      collect: '2027-01-25',
      delivered: '2027-02-19',
      freightUsd: 4300,
      documents: 1,
      lateDays: 30,
    })
    expect(r.split).toEqual({
      shipments: [
        {
          label: 'A',
          lineIds: ['l1', 'l2', 'l3', 'l4', 'l5'],
          collect: '2026-12-20',
          delivered: '2027-01-14',
          freightUsd: 4300,
        },
        {
          label: 'B',
          lineIds: ['l6'],
          collect: '2027-01-25',
          delivered: '2027-02-19',
          freightUsd: 2150,
        },
      ],
      freightUsd: 6450,
      deltaUsd: 2150,
      marginDeltaPts: -1,
      documents: 2,
    })
  })

  it('more than two shipments; an unknown ready date goes last; no revenue, no margin delta', () => {
    const r = proposeSplitScenarios({
      lines: [line(1, '2026-12-01'), line(2, '2027-01-25'), line(3, '2027-01-10'), line(4, null)],
      transitDays: 10,
      freightUsd: 1000,
      extraShipmentUsd: 500,
      requiredDeliveryDate: '2026-12-20',
      revenueUsd: null,
    })
    expect(r.together.collect).toBeNull()
    expect(r.together.lateDays).toBeNull()
    expect(r.split!.shipments.map((s) => [s.label, s.lineIds])).toEqual([
      ['A', ['l1']],
      ['B', ['l3']],
      ['C', ['l2']],
      ['D', ['l4']],
    ])
    expect(r.split!.shipments[3]!.delivered).toBeNull()
    expect(r.split!.marginDeltaPts).toBeNull()
  })

  it('nothing to split when every line is on time, every line is late, or there is no client date', () => {
    const base = { transitDays: 10, freightUsd: 1, extraShipmentUsd: 1, revenueUsd: 1 }
    expect(
      proposeSplitScenarios({
        ...base,
        lines: [line(1, '2026-12-01')],
        requiredDeliveryDate: '2026-12-20',
      }).split
    ).toBeNull()
    expect(
      proposeSplitScenarios({
        ...base,
        lines: [line(1, '2027-12-01')],
        requiredDeliveryDate: '2026-12-20',
      }).split
    ).toBeNull()
    expect(proposeSplitScenarios({ ...base, lines, requiredDeliveryDate: null })).toMatchObject({
      split: null,
      together: { lateDays: null },
    })
  })
})

describe('partialShipmentAllowed', () => {
  it('silence asks the client; an explicit yes allows; any no forbids', () => {
    const pos = [{ number: 'INDUS/PO0001', splitsCollection: true }]
    const r = partialShipmentAllowed({ clientPo: 'silent', oaTerms: 'silent', supplierPos: pos })
    expect(r.verdict).toBe('needs_client_consent')
    expect(r.sentence).toMatch(/asked to confirm before shipment A is booked/)
    expect(r.rows.map((x) => x.value)).toEqual(['Silent', 'Silent', 'Two collections'])
    expect(
      partialShipmentAllowed({ clientPo: 'allowed', oaTerms: 'silent', supplierPos: [] })
    ).toMatchObject({ verdict: 'allowed' })
    expect(
      partialShipmentAllowed({
        clientPo: 'silent',
        oaTerms: 'allowed',
        supplierPos: [{ number: 'P', splitsCollection: false }],
      }).rows[2]!.value
    ).toBe('One collection')
    const no = partialShipmentAllowed({
      clientPo: 'allowed',
      oaTerms: 'not_allowed',
      supplierPos: [],
    })
    expect(no.verdict).toBe('not_allowed')
    expect(no.rows.map((x) => x.reason)).toEqual(['States it', 'Our terms state it'])
    expect(no.sentence).toMatch(/not allowed/)
    expect(
      partialShipmentAllowed({ clientPo: 'allowed', oaTerms: 'allowed', supplierPos: [] }).sentence
    ).toMatch(/is allowed/)
  })
})

describe('splitDocumentPlan', () => {
  it('suffixes per shipment, invoices per shipment, payments by line', () => {
    const p = splitDocumentPlan({
      shipments: [
        { label: 'A', lineIds: ['l1'], collect: '2026-12-20' },
        { label: 'B', lineIds: ['l2'], collect: null },
      ],
      plBase: 'INDUS/PL0874',
      dnBase: 'INDUS/DN0412',
      inspectionRequired: true,
      advancePct: 30,
    })
    expect(p).toEqual({
      inspection: '2 visits, one per shipment',
      packingLists: ['INDUS/PL0874-01', 'INDUS/PL0874-02'],
      deliveryNotes: ['INDUS/DN0412-01', 'INDUS/DN0412-02'],
      invoices: [
        'A: its lines less the 30% advance, due from 2026-12-20',
        'B: the rest, due from its date',
      ],
      supplierPayments: 'Split by line: each supplier is paid for the lines in each shipment',
    })
    const one = splitDocumentPlan({
      shipments: [{ label: 'A', lineIds: [], collect: null }],
      plBase: 'PL',
      dnBase: 'DN',
      inspectionRequired: false,
      advancePct: null,
    })
    expect(one).toMatchObject({
      inspection: 'Not required',
      packingLists: ['PL'],
      invoices: ['A: its lines, due from its date'],
      supplierPayments: 'Unchanged',
    })
  })
})

describe('readPartialTerm', () => {
  it('reads a term about part shipments; silence otherwise', () => {
    expect(readPartialTerm(['Partial shipments allowed.'])).toBe('allowed')
    expect(
      readPartialTerm([
        'Part shipments are not permitted without consent.',
        'Partial shipments allowed.',
      ])
    ).toBe('not_allowed')
    expect(readPartialTerm(['Split shipment prohibited'])).toBe('not_allowed')
    expect(readPartialTerm(['Delivery: 6 weeks', 'Partial delivery to be agreed'])).toBe('silent')
    expect(readPartialTerm([])).toBe('silent')
  })
})
