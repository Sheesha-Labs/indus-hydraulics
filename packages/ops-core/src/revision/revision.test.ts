import { describe, expect, it } from 'vitest'
import { changeCount, diffRevision, type CurrentLine } from './diff'
import { revisionImpact, rfqImpactSentence, type LineSource } from './impact'

const cur: CurrentLine[] = [
  {
    lineId: 'a',
    lineNo: 1,
    description: 'Ball valve 2 inch CL300 RF',
    clientPartNo: 'CP-100',
    qty: 10,
    uom: 'EA',
    specNotes: null,
  },
  {
    lineId: 'b',
    lineNo: 2,
    description: 'Gate valve 4 inch CL600 RTJ',
    clientPartNo: null,
    qty: 4,
    uom: 'EA',
    specNotes: null,
  },
  {
    lineId: 'c',
    lineNo: 3,
    description: 'Spiral wound gasket 2 inch CL300',
    clientPartNo: null,
    qty: 40,
    uom: 'EA',
    specNotes: null,
  },
  {
    lineId: 'd',
    lineNo: 4,
    description: 'Stud bolt B7 5/8 x 4',
    clientPartNo: null,
    qty: 100,
    uom: 'EA',
    specNotes: null,
  },
  {
    lineId: 'e',
    lineNo: 5,
    description: 'Check valve 3 inch CL150',
    clientPartNo: 'CP-500',
    qty: 2,
    uom: 'EA',
    specNotes: 'Body WCB',
  },
]

describe('diffRevision', () => {
  it('matches by part number, line number and description, and finds added and removed lines', () => {
    const d = diffRevision(cur, [
      { clientPartNo: 'cp100', description: 'Ball valve', qty: 16 },
      { lineNo: 2, description: 'Gate valve 4 inch CL600', qty: 2 },
      { description: 'Spiral wound gasket 2 inch CL300', qty: 40 },
      { clientPartNo: 'CP-500', description: 'Check valve', qty: 2, specNotes: 'Body LCC' },
      { description: 'Blind flange 6 inch CL300', qty: 3, uom: 'EA' },
    ])
    const by = Object.fromEntries(d.rows.map((r) => [r.lineId ?? r.item, r]))
    expect(by.a).toMatchObject({ change: 'qty_up', r2Qty: 16, matchedBy: 'part_no' })
    expect(by.b).toMatchObject({ change: 'qty_down', matchedBy: 'line_no' })
    expect(by.c).toMatchObject({ change: 'unchanged', matchedBy: 'description' })
    expect(by.d).toMatchObject({ change: 'removed', r2Qty: null })
    expect(by.e).toMatchObject({ change: 'spec_changed', specAfter: 'Body LCC' })
    expect(by['Blind flange 6 inch CL300']).toMatchObject({ change: 'added', lineId: null })
    expect(d.unsure).toEqual([])
    expect(changeCount(d)).toBe(5)
  })

  it('never guesses between two close descriptions', () => {
    const two: CurrentLine[] = [
      {
        ...cur[0]!,
        lineId: 'x',
        lineNo: 1,
        clientPartNo: null,
        description: 'Ball valve 2 inch CL300',
      },
      {
        ...cur[0]!,
        lineId: 'y',
        lineNo: 2,
        clientPartNo: null,
        description: 'Ball valve 2 inch CL600',
      },
    ]
    const d = diffRevision(two, [{ description: 'Ball valve 2 inch', qty: 5 }])
    expect(d.unsure).toHaveLength(1)
    expect([...d.unsure[0]!.candidates].sort((a, b) => a - b)).toEqual([1, 2])
    // The candidates are not read as removed.
    expect(d.rows.filter((r) => r.change === 'removed')).toEqual([])
  })

  it('a duplicated part number is Unsure, an id always wins', () => {
    const dup: CurrentLine[] = [
      { ...cur[0]!, lineId: 'x', lineNo: 1 },
      { ...cur[0]!, lineId: 'y', lineNo: 2 },
    ]
    expect(
      diffRevision(dup, [{ clientPartNo: 'CP-100', description: 'x', qty: 1 }]).unsure
    ).toHaveLength(1)
    const d = diffRevision(dup, [{ lineId: 'y', clientPartNo: 'CP-100', description: 'x', qty: 1 }])
    expect(d.rows.find((r) => r.lineId === 'y')).toMatchObject({
      matchedBy: 'id',
      change: 'qty_down',
    })
    expect(d.rows.find((r) => r.lineId === 'x')).toMatchObject({ change: 'removed' })
  })

  it('a line number contradicted by the description is not trusted', () => {
    const d = diffRevision(cur, [{ lineNo: 4, description: 'Ball valve 2 inch CL300 RF', qty: 10 }])
    expect(d.rows.find((r) => r.lineId === 'a')).toMatchObject({
      change: 'unchanged',
      matchedBy: 'description',
    })
  })
})

describe('revisionImpact', () => {
  const R1 = { id: 'r1', ref: 'IH-RFQ-0001' }
  const R2 = { id: 'r2', ref: 'IH-RFQ-0002' }
  const src = (o: Partial<LineSource>): LineSource => ({
    quotedQty: null,
    moq: null,
    rfq: R1,
    askedOn: [R1],
    rate: 100,
    ...o,
  })

  it('recalculates within the quoted quantity and re-quotes beyond it', () => {
    const d = diffRevision(cur, [
      { lineId: 'a', description: '', qty: 16 },
      { lineId: 'b', description: '', qty: 2 },
      { lineId: 'c', description: '', qty: 40 },
      { lineId: 'e', description: '', qty: 2, specNotes: 'Body WCB' },
      { description: 'Blind flange 6 inch CL300', qty: 3 },
    ])
    const sources = new Map<string, LineSource>([
      ['a', src({ quotedQty: 20 })],
      ['b', src({ rfq: R2, askedOn: [R2], moq: 1 })],
      ['d', src({ rfq: R2, askedOn: [R2] })],
    ])
    const imp = revisionImpact(d.rows, sources, () => ({ groupName: 'Flanges', rfqs: [R2] }))
    const by = Object.fromEntries(imp.rows.map((r) => [r.lineId ?? 'new', r]))
    expect(by.a).toMatchObject({ impact: 'recalculate', deltaValue: 600 })
    expect(by.b).toMatchObject({ impact: 'holds', deltaValue: -200 })
    expect(by.c).toMatchObject({ impact: 'none' })
    expect(by.d).toMatchObject({
      impact: 'drop',
      impactText: 'Drop from IH-RFQ-0002',
      deltaValue: -10000,
    })
    expect(by.e).toMatchObject({ impact: 'none' })
    expect(by.new).toMatchObject({
      impact: 'allocate',
      impactText: 'New line · allocate to Flanges',
    })
    expect(imp.supplierImpact).toBe(true)
    expect(imp.needsNewPrices).toBe(true)
    const r2 = imp.rfqs.find((r) => r.rfqId === 'r2')!
    expect(rfqImpactSentence(r2)).toBe('add new line, drop #4')
  })

  it('crossing the quoted quantity, falling below MOQ and a spec change re-quote', () => {
    const d = diffRevision(cur, [
      { lineId: 'a', description: '', qty: 30 },
      { lineId: 'b', description: '', qty: 1 },
      { lineId: 'c', description: '', qty: 40 },
      { lineId: 'd', description: '', qty: 100 },
      { lineId: 'e', description: '', qty: 2, specNotes: 'Body LCC' },
    ])
    const imp = revisionImpact(
      d.rows,
      new Map([
        ['a', src({ quotedQty: 20 })],
        ['b', src({ moq: 2 })],
        ['e', src({})],
      ]),
      () => null
    )
    expect(imp.rows.filter((r) => r.impact === 're_quote').map((r) => r.lineNo)).toEqual([1, 2, 5])
    expect(imp.rows.find((r) => r.lineNo === 1)!.impactText).toBe(
      'Re-quote IH-RFQ-0001 · quoted for 20'
    )
    expect(imp.rows.find((r) => r.lineNo === 2)!.impactText).toBe(
      'Re-quote IH-RFQ-0001 · below MOQ 2'
    )
    expect(rfqImpactSentence(imp.rfqs[0]!)).toBe('re-quote #1, #2, #5')
  })

  it('a quantity down that holds tells no supplier; a quantity up with no selection asks again', () => {
    const down = revisionImpact(
      diffRevision(cur.slice(0, 1), [{ lineId: 'a', description: '', qty: 5 }]).rows,
      new Map([['a', src({})]]),
      () => null
    )
    expect(down.supplierImpact).toBe(false)
    expect(rfqImpactSentence(down.rfqs[0]!)).toBe('#1 qty down, existing price holds')
    const up = revisionImpact(
      diffRevision(cur.slice(0, 1), [{ lineId: 'a', description: '', qty: 50 }]).rows,
      new Map([['a', src({ rfq: null, askedOn: [R1, R2] })]]),
      () => null
    )
    expect(up.rows[0]).toMatchObject({
      impact: 're_quote',
      impactText: 'Ask IH-RFQ-0001, IH-RFQ-0002 again · no price selected',
    })
    expect(up.rfqs).toHaveLength(2)
  })
})
