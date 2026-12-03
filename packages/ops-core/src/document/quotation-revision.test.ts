import { describe, expect, it } from 'vitest'
import { buildRevisionMeta, type QuotationRevisionSide } from './quotation-revision'

const r1: QuotationRevisionSide = {
  number: 'INDUS/Q26941',
  date: '2026-11-12',
  revision: 1,
  total: 145191.96,
  currency: 'USD',
  lines: [
    { lineNo: 1, description: 'Trim set 2 inch', qty: 8, uom: 'EA', rate: 3940, status: 'priced' },
    { lineNo: 2, description: 'Trim set 4 inch', qty: 12, uom: 'EA', rate: 7880, status: 'priced' },
    {
      lineNo: 3,
      description: 'Seal kit',
      qty: 20,
      uom: 'EA',
      rate: null,
      status: 'price_to_follow',
    },
    { lineNo: 4, description: 'Gasket set', qty: 40, uom: 'EA', rate: 55, status: 'priced' },
  ],
}

describe('buildRevisionMeta', () => {
  it('lists quantities, prices, a priced line, added and removed lines, and the total', () => {
    const m = buildRevisionMeta(r1, {
      ...r1,
      number: 'INDUS/Q26941-R2',
      date: '2026-11-20',
      revision: 2,
      total: 157587.08,
      lines: [
        { ...r1.lines[0]!, qty: 10 },
        { ...r1.lines[1]!, rate: 7650 },
        { ...r1.lines[2]!, rate: 120, status: 'priced' },
        { lineNo: 5, description: 'Blind flange', qty: 3, uom: 'EA', rate: 410, status: 'priced' },
      ],
    })
    expect(m.title).toBe('Revision 2 — supersedes R1 dated 2026-11-12')
    expect(m.changes.map((c) => c.field)).toEqual([
      'qty',
      'unit_price',
      'priced',
      'removed',
      'added',
      'total',
    ])
    expect(m.changes.at(-1)!.text).toBe('Total USD 145,191.96 → 157,587.08')
    expect(m.noteLabel).toBe('Changes from R1')
    expect(m.noteText).toMatch(
      /^Supersedes R1 \(INDUS\/Q26941 dated 2026-11-12\)\. Line 1 quantity 8 → 10 EA\./
    )
  })

  it('says so when nothing changed', () => {
    const m = buildRevisionMeta(r1, { ...r1, revision: 2 })
    expect(m.changes).toEqual([])
    expect(m.noteText).toBe(
      'Supersedes R1 (INDUS/Q26941 dated 2026-11-12). No change to lines or prices.'
    )
  })
})
