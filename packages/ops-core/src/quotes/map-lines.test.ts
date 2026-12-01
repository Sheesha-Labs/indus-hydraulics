import { describe, expect, it } from 'vitest'
import {
  quoteDescriptionSimilarity,
  kitCovers,
  mapQuoteLine,
  mapQuoteLines,
  type CapturedLineForMapping,
  type RfqLineRef,
} from './map-lines'
import { certificationBelow, compareParts, splitDesignation } from './part-lookalike'

describe('compareParts (P14 look-alike rules)', () => {
  it.each([
    ['6316-C3', 'SKF', '6316 C3', 'SKF', 'same'],
    ['6316C3', null, '6316-C3', 'SKF', 'same'],
    ['22320 CC/W33', 'SKF', '22320CCW33', 'skf', 'same'],
    ['22320 CC/W33', 'SKF', '22320 CC/W33', 'FAG', 'same_designation_other_make'],
    ['6205-2RS', 'SKF', '6205-2RS', 'NSK', 'same_designation_other_make'],
    ['22320 CC/W33', 'SKF', '22320 EK', 'SKF', 'suffix_variant'],
    ['22320 CC/W33', 'SKF', '22320 EK', 'FAG', 'suffix_variant'],
    ['6205-2RS', null, '6205-ZZ', null, 'suffix_variant'],
    ['6316-C3', null, '6316', null, 'suffix_variant'],
    ['NU 2215 ECP', null, 'NU 2215 ECJ', null, 'suffix_variant'],
    ['30222', null, '32222', null, 'lookalike_digit'],
    ['32222', null, '30222', null, 'lookalike_digit'],
    ['6316', null, '6318', null, 'lookalike_digit'],
    ['A10VSO71', null, 'A1OVSO71', null, 'lookalike_digit'],
    ['TEST-0005', null, 'TEST-0006', null, 'lookalike_digit'],
    ['SK-90', null, 'SK-96', null, 'lookalike_digit'],
    ['30222', null, '30224', null, 'lookalike_digit'],
    ['6205', null, '62050', null, 'different'],
    ['6205', null, '7312', null, 'different'],
    ['BV-200', null, 'GV-450', null, 'different'],
    [null, null, '6205', null, 'different'],
    ['6205', null, null, null, 'different'],
    ['3/4" NPT', null, '3/4 NPT', null, 'same'],
    ['M12x1.5', 'Parker', 'M12X1,5', 'Parker Hannifin', 'same'],
    ['KX-40', 'ACME', 'KX40', 'ACME GmbH', 'same'],
    ['KX-40', 'ACME', 'KX-40', 'OTHERCO', 'same_designation_other_make'],
  ] as const)('%s %s vs %s %s → %s', (ap, am, op, om, want) => {
    expect(compareParts({ partNo: ap, make: am }, { partNo: op, make: om })).toBe(want)
  })

  it('splits base and suffix', () => {
    expect(splitDesignation('22320 CC/W33')).toEqual({ base: '22320', suffix: 'CCW33' })
    expect(splitDesignation('6205-2RS')).toEqual({ base: '6205', suffix: '2RS' })
    expect(splitDesignation('NU 2215 ECP')).toEqual({ base: 'NU2215', suffix: 'ECP' })
  })

  it('certification below the ask', () => {
    expect(certificationBelow('EN 10204 3.2', 'EN 10204 3.1')).toBe(true)
    expect(certificationBelow('3.1', 'EN10204 3.2')).toBe(false)
    expect(certificationBelow('3.1', 'mill certificate')).toBe(false)
    expect(certificationBelow(null, '2.2')).toBe(false)
  })
})

const RFQ: RfqLineRef[] = [
  {
    enquiryLineId: 'L1',
    position: 1,
    internalRef: '0444-01',
    partNo: '22320 CC/W33',
    make: 'SKF',
    description: 'Spherical roller bearing',
    qty: '4',
    uom: 'EA',
    certification: null,
  },
  {
    enquiryLineId: 'L2',
    position: 2,
    internalRef: '0444-02',
    partNo: '6205-2RS',
    make: null,
    description: 'Deep groove ball bearing',
    qty: '40',
    uom: 'EA',
    certification: '3.2',
  },
  {
    enquiryLineId: 'L3',
    position: 3,
    internalRef: '0444-03',
    partNo: '32222',
    make: null,
    description: 'Taper roller bearing',
    qty: '6',
    uom: 'EA',
    certification: null,
  },
  {
    enquiryLineId: 'L4',
    position: 4,
    internalRef: '0444-04',
    partNo: 'HYD-100',
    make: null,
    description: 'Hydraulic hose 1/2 inch 2SN',
    qty: '50',
    uom: 'M',
    certification: null,
  },
  {
    enquiryLineId: 'L5',
    position: 5,
    internalRef: '0444-05',
    partNo: 'FIT-12',
    make: null,
    description: 'Hose fitting JIC 12',
    qty: '10',
    uom: 'EA',
    certification: null,
  },
]

const L = (p: Partial<CapturedLineForMapping>): CapturedLineForMapping => ({
  supplierItemNo: null,
  offeredPartNo: null,
  offeredMake: null,
  description: null,
  lineState: 'quoted',
  qty: null,
  uom: null,
  priceBasis: 'piece',
  basisQty: null,
  unitPriceReading: null,
  conditions: [],
  mapsTo: null,
  ...p,
})

describe('mapQuoteLine', () => {
  it('(1) an echoed internal reference maps Sure when the part agrees', () => {
    const m = mapQuoteLine(
      L({
        offeredPartNo: '22320 CC/W33',
        offeredMake: 'SKF',
        mapsTo: { kind: 'internal_ref', value: '0444-01' },
        qty: '4',
      }),
      { rfqLines: RFQ }
    )
    expect(m).toMatchObject({
      enquiryLineId: 'L1',
      method: 'internal_ref',
      confidence: 'sure',
      kind: 'exact',
      hints: [],
    })
  })

  it('(1) the reference printed in the item column counts as echoed', () => {
    expect(
      mapQuoteLine(L({ supplierItemNo: 'Your ref 0444-03', description: 'TRB' }), { rfqLines: RFQ })
    ).toMatchObject({ enquiryLineId: 'L3', method: 'internal_ref' })
  })

  it('(1) vs (2) disagreeing is mapping_unsure', () => {
    const m = mapQuoteLine(
      L({ offeredPartNo: '6205-2RS', mapsTo: { kind: 'internal_ref', value: '0444-01' } }),
      { rfqLines: RFQ }
    )
    expect(m.confidence).toBe('unsure')
    expect(m.hints[0]).toMatchObject({ kind: 'mapping_unsure' })
  })

  it('(2) part number, same make → exact Sure', () => {
    expect(
      mapQuoteLine(L({ offeredPartNo: '6205 2RS', qty: '40' }), { rfqLines: RFQ })
    ).toMatchObject({ enquiryLineId: 'L2', method: 'part_no', confidence: 'sure', kind: 'exact' })
  })

  it('(2) another make is an alternative, never exact', () => {
    const m = mapQuoteLine(L({ offeredPartNo: '22320 CC/W33', offeredMake: 'FAG', qty: '4' }), {
      rfqLines: RFQ,
    })
    expect(m).toMatchObject({
      enquiryLineId: 'L1',
      kind: 'alternative',
      isAlternativeMake: true,
      confidence: 'likely',
    })
    expect(m.hints.map((h) => h.kind)).toEqual(['make_differs'])
  })

  it('(2) a suffix variant is an alternative with a deviation', () => {
    const m = mapQuoteLine(L({ offeredPartNo: '22320 EK', offeredMake: 'SKF', qty: '4' }), {
      rfqLines: RFQ,
    })
    expect(m).toMatchObject({
      enquiryLineId: 'L1',
      kind: 'alternative',
      comparison: 'suffix_variant',
    })
    expect(m.hints[0]).toMatchObject({ kind: 'make_differs', details: { deviation: 'suffix' } })
  })

  it('(1) an echoed reference with a one-digit look-alike part still asks', () => {
    const m = mapQuoteLine(
      L({ offeredPartNo: '30222', qty: '6', mapsTo: { kind: 'internal_ref', value: '0444-03' } }),
      { rfqLines: RFQ }
    )
    expect(m.enquiryLineId).toBeNull()
    expect(m.hints[0]).toMatchObject({ kind: 'unmatched_line', details: { position: 3 } })
  })

  it('(1) an echoed reference with another part is mapping_unsure', () => {
    const m = mapQuoteLine(
      L({ offeredPartNo: 'ZZZ-999', mapsTo: { kind: 'internal_ref', value: '0444-02' } }),
      { rfqLines: RFQ }
    )
    expect(m).toMatchObject({ enquiryLineId: 'L2', confidence: 'unsure' })
    expect(m.hints[0]).toMatchObject({ kind: 'mapping_unsure' })
  })

  it('(2) a one-digit look-alike maps to nothing and asks', () => {
    const m = mapQuoteLine(L({ offeredPartNo: '30222', qty: '6' }), { rfqLines: RFQ })
    expect(m.enquiryLineId).toBeNull()
    expect(m.hints).toEqual([
      {
        kind: 'unmatched_line',
        details: { offered: '30222', asked: '32222', enquiryLineId: 'L3', position: 3 },
      },
    ])
  })

  it('(3) description in the group → Likely', () => {
    expect(
      mapQuoteLine(L({ description: 'Hydraulic hose 1/2 inch 2SN' }), { rfqLines: RFQ })
    ).toMatchObject({ enquiryLineId: 'L4', method: 'description', confidence: 'likely' })
  })

  it('(4) the model mapsTo part_no is Likely at most', () => {
    expect(
      mapQuoteLine(L({ description: 'item', mapsTo: { kind: 'part_no', value: 'FIT-12' } }), {
        rfqLines: RFQ,
      })
    ).toMatchObject({ enquiryLineId: 'L5', method: 'model', confidence: 'likely' })
  })

  it('no evidence → no mapping, mapping_unsure', () => {
    const m = mapQuoteLine(L({ description: 'something else entirely' }), { rfqLines: RFQ })
    expect(m.enquiryLineId).toBeNull()
    expect(m.hints).toEqual([
      { kind: 'mapping_unsure', details: { candidates: [], reason: 'no_evidence' } },
    ])
  })

  it('regret and to_follow carry their kind', () => {
    expect(
      mapQuoteLine(L({ offeredPartNo: '6205-2RS', lineState: 'regret' }), { rfqLines: RFQ }).kind
    ).toBe('regret')
    expect(
      mapQuoteLine(L({ offeredPartNo: '6205-2RS', lineState: 'to_follow' }), { rfqLines: RFQ }).kind
    ).toBe('to_follow')
  })

  it('MOQ above the ask: the extra cost computed', () => {
    const m = mapQuoteLine(
      L({
        offeredPartNo: '6205-2RS',
        qty: '50',
        unitPriceReading: '96',
        conditions: ['MOQ 50 pcs'],
      }),
      { rfqLines: RFQ }
    )
    expect(m.hints).toEqual([
      {
        kind: 'moq',
        details: { asked: '40', offered: '50', moqText: 'MOQ 50 pcs', extraCost: '960.00' },
      },
    ])
  })

  it('fewer than asked → partial with quantity_differs', () => {
    const m = mapQuoteLine(L({ offeredPartNo: '6205-2RS', qty: '30' }), { rfqLines: RFQ })
    expect(m.kind).toBe('partial')
    expect(m.hints[0]).toMatchObject({ kind: 'quantity_differs' })
  })

  it('a condition naming another line → conditional', () => {
    const m = mapQuoteLine(
      L({ offeredPartNo: 'HYD-100', qty: '50', conditions: ['valid only if ordered with item 5'] }),
      { rfqLines: RFQ }
    )
    expect(m).toMatchObject({ kind: 'conditional', conditionLineIds: ['L5'] })
  })

  it('per reel against metres → uom_conversion', () => {
    const m = mapQuoteLine(
      L({
        offeredPartNo: 'HYD-100',
        qty: '50',
        priceBasis: 'reel',
        basisQty: '25',
        unitPriceReading: '475',
      }),
      { rfqLines: RFQ }
    )
    expect(m.hints.map((h) => h.kind)).toContain('uom_conversion')
  })

  it('certification below the ask', () => {
    const m = mapQuoteLine(L({ offeredPartNo: '6205-2RS', qty: '40' }), {
      rfqLines: RFQ,
      certificationOffered: 'EN 10204 3.1',
    })
    expect(m.hints).toEqual([
      { kind: 'certification_below', details: { asked: '3.2', offered: 'EN 10204 3.1' } },
    ])
  })
})

describe('kits and similarity', () => {
  it('a line naming two RFQ parts is a kit', () => {
    expect(
      kitCovers(
        {
          offeredPartNo: null,
          description: 'Hose assembly HYD-100 with FIT-12 both ends',
          supplierItemNo: null,
        },
        RFQ
      )
    ).toEqual(['L4', 'L5'])
    const [m] = mapQuoteLines([L({ description: 'Kit 0444-04 + 0444-05' })], { rfqLines: RFQ })
    expect(m!.hints).toEqual([
      { kind: 'kit_covers_lines', details: { enquiryLineIds: ['L4', 'L5'] } },
    ])
  })
  it('trigram similarity', () => {
    expect(quoteDescriptionSimilarity('Taper roller bearing', 'taper roller bearing')).toBe(1)
    expect(quoteDescriptionSimilarity('Ball valve', 'Gate valve')).toBeLessThan(0.75)
  })
})
