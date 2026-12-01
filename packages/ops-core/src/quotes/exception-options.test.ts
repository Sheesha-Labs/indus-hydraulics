import { describe, expect, it } from 'vitest'
import { moqExtraCost, optionsFor, readingsOf } from './exception-options'

describe('optionsFor (board 143)', () => {
  it('MOQ: keep the asked quantity (suggested) or quote the MOQ; extra cost computed', () => {
    const o = optionsFor('moq', {
      asked: '40',
      offered: '50',
      extraCost: '960.00',
      currency: 'USD',
    })
    expect(o.map((x) => x.id)).toEqual(['keep_asked', 'quote_offered'])
    expect(o[0]).toMatchObject({ label: 'Keep 40 and note the MOQ', suggested: true })
    expect(o[0]!.effect).toBe('Compare shows the 50-unit total; extra 10 units USD 960.00')
    expect(o[1]).toMatchObject({ ownerOnly: true, writes: { qtyOffered: '50' } })
    expect(moqExtraCost('40', '50', '96')).toBe('960.00')
  })

  it('per set of 2 → per piece, printed kept; surcharge noted', () => {
    const o = optionsFor('price_basis_conversion', {
      printed: '1.385,00',
      basis: 'set',
      basisQty: '2',
      perPiece: '692.50',
      note: 'EUR 1.385,00 per set of 2 → 692.50 per piece',
      surcharge: true,
      currency: 'EUR',
    })
    expect(o[0]).toMatchObject({
      id: 'convert',
      label: 'EUR 692.50 per piece + surcharge pending',
      ownerOnly: true,
      writes: { unitPrice: '692.50' },
    })
    expect(o[0]!.effect).toContain('EUR 1.385,00 per set of 2 → 692.50 per piece')
    expect(o[1]).toMatchObject({ id: 'treat_as_piece', writes: { priceBasis: 'piece' } })
  })

  it('per reel → per metre computed', () => {
    const o = optionsFor('uom_conversion', {
      printed: '475',
      basis: 'reel',
      basisQty: '25',
      asked: 'M',
      currency: 'AED',
    })
    expect(o[0]!.effect).toBe('Unit price shown per reel (AED 475.00) and per M (AED 19.00)')
    expect(o[0]!.writes).toEqual({ perUnit: '19.00' })
  })

  it('currency is asked or decided with a reason, never assumed', () => {
    const o = optionsFor('currency_unclear', {})
    expect(o).toEqual([
      expect.objectContaining({ id: 'ask_currency', suggested: true, asks: 'currency' }),
      expect.objectContaining({ id: 'set_currency', ownerOnly: true, needsReason: true }),
    ])
    expect(JSON.stringify(o)).not.toMatch(/assume AED/i)
  })

  it('an unreadable value offers both readings and a clearer copy', () => {
    expect(readingsOf('1.385')).toEqual([
      { id: 'reading_dot', value: '1.385', label: '1.385' },
      { id: 'reading_comma', value: '1385', label: '1,385.00' },
    ])
    const o = optionsFor('unreadable_value', { printed: '1.385', currency: 'EUR' })
    expect(o.map((x) => x.id)).toEqual(['reading_dot', 'reading_comma', 'ask_clearer'])
    expect(o[1]).toMatchObject({ ownerOnly: true, writes: { unitPrice: '1385' } })
  })

  it('unmatched line: alternative (Likely), match, ignore', () => {
    const o = optionsFor('unmatched_line', {
      offered: '30222',
      asked: '32222',
      enquiryLineId: 'L3',
      position: 3,
    })
    expect(o.map((x) => [x.id, x.label])).toEqual([
      ['new_alternative', 'New alternative for line 3'],
      ['match_line', 'Match to line 3'],
      ['ignore', 'Ignore this line'],
    ])
    expect(o[0]).toMatchObject({
      confidence: 'Likely',
      writes: { enquiryLineId: 'L3', kind: 'alternative' },
    })
  })

  it('kit, make, certification, total and FX each give two or three options', () => {
    for (const [k, d] of [
      ['kit_covers_lines', { enquiryLineIds: ['L4', 'L5'] }],
      ['make_differs', { asked: 'SKF', offered: 'FAG', line: 2 }],
      ['certification_below', { asked: '3.2', offered: '3.1' }],
      ['total_mismatch', { difference: '12.50', currency: 'AED' }],
      ['fx_stale', { latestRate: '3.981', latestDate: '2026-11-10' }],
      ['mapping_unsure', { candidates: ['L1', 'L2'] }],
    ] as const) {
      const o = optionsFor(k, d)
      expect(o.length).toBeGreaterThanOrEqual(2)
      expect(o.length).toBeLessThanOrEqual(3)
      expect(o.filter((x) => x.suggested).length).toBeLessThanOrEqual(1)
    }
  })
})
