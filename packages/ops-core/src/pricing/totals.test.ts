import { describe, expect, it } from 'vitest'
import { quoteTotals, type PricingTotalsLine } from './totals'

/**
 * C37 fixture (Round 3 values, neutral lines): 12 USD lines. Line 4 = 6 × 3,231.71 = 19,390.26; line 12 =
 * 4 × 3,098.78 = 12,395.12; ten more lines sum to 125,801.70 (nine of 12,000.00 and one of 17,801.70).
 */
function fixture(line12: 'priced' | 'price_to_follow'): PricingTotalsLine[] {
  const ten: PricingTotalsLine[] = [
    ...Array.from({ length: 9 }, () => ({ qty: '1', rate: '12000.00', status: 'priced' as const })),
    { qty: '1', rate: '17801.70', status: 'priced' as const },
  ]
  return [
    ten[0]!,
    ten[1]!,
    ten[2]!,
    { qty: '6', rate: '3231.71', status: 'priced' },
    ...ten.slice(3),
    line12 === 'priced'
      ? { qty: '4', rate: '3098.78', status: 'priced' }
      : { qty: '4', rate: null, status: 'price_to_follow' },
  ]
}

describe('quoteTotals (C37)', () => {
  it('R1: line 12 price to follow → subtotal 145,191.96', () => {
    const t = quoteTotals({
      lines: fixture('price_to_follow'),
      currency: 'USD',
      vatTreatment: 'export_zero_rated',
    })
    expect(t.lines[3]!.amount).toBe('19390.26')
    expect(t.subtotal).toBe('145191.96')
    expect(t.unpriced).toEqual([11])
    expect(t.lines[11]!.amount).toBeNull()
  })

  it('R2 local 5%: subtotal 157,587.08, VAT 7,879.35, total 165,466.43, VAT in AED at 3.6725 pinned', () => {
    const t = quoteTotals({
      lines: fixture('priced'),
      currency: 'USD',
      vatTreatment: 'local_standard',
      fxToAed: '3.6725',
    })
    expect(t.lines[11]!.amount).toBe('12395.12')
    expect(t.subtotal).toBe('157587.08')
    expect(t.vat).toBe('7879.35')
    expect(t.total).toBe('165466.43')
    expect(t.vatAed).toBe('28936.91')
    expect(t.lines[0]!.taxPct).toBe('5.00')
  })

  it('R2 export zero-rated: VAT 0, total 157,587.08, no AED VAT line', () => {
    const t = quoteTotals({
      lines: fixture('priced'),
      currency: 'USD',
      vatTreatment: 'export_zero_rated',
      fxToAed: '3.6725',
    })
    expect(t.vat).toBe('0.00')
    expect(t.total).toBe('157587.08')
    expect(t.vatAed).toBeNull()
  })

  it('mixed: goods 0%, local services 5% per line', () => {
    const t = quoteTotals({
      lines: [
        { qty: '2', rate: '100.00', status: 'priced' },
        { qty: '1', rate: '50.00', status: 'priced', vatTreatment: 'local_standard' },
        { qty: '1', rate: null, status: 'not_quoted' },
      ],
      currency: 'AED',
      vatTreatment: 'mixed',
    })
    expect(t.lines.map((l) => l.taxPct)).toEqual(['0.00', '5.00', '0.00'])
    expect(t.subtotal).toBe('250.00')
    expect(t.vat).toBe('2.50')
    expect(t.total).toBe('252.50')
    expect(t.unpriced).toEqual([2])
  })
})
