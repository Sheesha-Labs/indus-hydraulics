import { describe, expect, it } from 'vitest'
import { aliasTable, commodityStem, lineMatchesCommodity, makeKey, normaliseMake } from './makes'
import { checkLine, NO_LIST_NOTE } from './vendor-check'

describe('makes', () => {
  const t = aliasTable([
    { make: 'Alpha Bearing Works', aliases: ['ABW'] },
    { make: 'Brightline', aliases: [] },
  ])
  it('strips case, punctuation and corporate suffixes', () => {
    expect(makeKey('Brightline Gulf FZE')).toBe(makeKey('brightline'))
    expect(makeKey('A.B.W.')).toBe('abw')
    expect(normaliseMake('A.B.W.', t)).toBe('Alpha Bearing Works')
    expect(normaliseMake('BRIGHTLINE LLC', t)).toBe('Brightline')
  })
  it('generic words are no make', () => {
    for (const g of ['Unbranded', 'generic', 'OEM equivalent', ' ', null])
      expect(normaliseMake(g, t)).toBeNull()
  })
  it('an unknown make stays as offered', () => {
    expect(normaliseMake('Cobalt Precision', t)).toBe('Cobalt Precision')
  })
  it('commodity words find their lines', () => {
    expect(commodityStem('bearings')).toBe('bearing')
    expect(commodityStem('switches')).toBe('switch')
    expect(lineMatchesCommodity('Ball bearing 6316 C3', 'bearings')).toBe(true)
    expect(lineMatchesCommodity('Limit switch, roller lever', 'limit switches')).toBe(true)
    expect(lineMatchesCommodity('Gate valve 2 inch', 'bearings')).toBe(false)
  })
})

describe('vendor check', () => {
  const list = [{ make: 'Alpha Bearing Works' }, { make: 'Brightline' }]
  it('listed, not listed', () => {
    const r = checkLine({
      approvedMakes: list,
      offers: [{ quoteLineId: 'a', supplierId: 's1', make: 'Cobalt Precision' }],
    })
    expect(r.offers.map((o) => o.result)).toEqual(['not_listed'])
    const l = checkLine({
      approvedMakes: list,
      offers: [{ quoteLineId: 'b', supplierId: 's1', make: 'brightline gmbh' }],
    })
    expect(l.offers[0]).toMatchObject({ result: 'listed', canonical: 'Brightline' })
  })
  it('a listed offer covers the line: the others are excluded automatically', () => {
    const r = checkLine({
      approvedMakes: list,
      offers: [
        { quoteLineId: 'x', supplierId: 's1', make: 'Unbranded' },
        { quoteLineId: 'y', supplierId: 's2', make: 'Alpha Bearing Works' },
        { quoteLineId: 'z', supplierId: 's3', make: 'Cobalt Precision' },
      ],
    })
    expect(r.offers.map((o) => [o.quoteLineId, o.result, o.coveredBy])).toEqual([
      ['x', 'excluded', 'y'],
      ['y', 'listed', null],
      ['z', 'excluded', 'y'],
    ])
  })
  it('no list: every offer is listed and the line says so', () => {
    const r = checkLine({
      approvedMakes: null,
      offers: [{ quoteLineId: 'a', supplierId: 's', make: 'Anything' }],
    })
    expect(r).toMatchObject({ note: NO_LIST_NOTE, offers: [{ result: 'listed' }] })
  })
  it('an unknown make with no cover is unknown', () => {
    const r = checkLine({
      approvedMakes: list,
      offers: [{ quoteLineId: 'a', supplierId: 's', make: null }],
    })
    expect(r.offers[0]!.result).toBe('unknown')
  })
})
