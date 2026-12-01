import { describe, expect, it } from 'vitest'
import { pctChange, revisionDiff, type RevisionSide } from './revision-diff'

const side = (p: Partial<RevisionSide>): RevisionSide => ({
  lines: [],
  incoterm: null,
  validityDays: null,
  payment: null,
  currency: 'USD',
  ...p,
})
const line = (
  key: string,
  unitPrice: string,
  lead: number | null,
  text: string | null,
  position = 1
) => ({
  key,
  label: key,
  position,
  unitPrice,
  printed: unitPrice,
  leadTimeDays: lead,
  leadTimeText: text,
})

describe('revisionDiff (board 145)', () => {
  it('% change on unit prices, weeks on lead time, changed terms', () => {
    const v1 = side({
      lines: [line('6316C3', '98', 42, '6 weeks'), line('22220E1K', '318', 42, '6 weeks', 2)],
      incoterm: 'FOB Qingdao',
      validityDays: 30,
      payment: '100% advance',
    })
    const v2 = side({
      lines: [line('6316C3', '91.5', 28, '4 weeks'), line('22220E1K', '305', 28, '4 weeks', 2)],
      incoterm: 'CIF Jebel Ali',
      validityDays: 45,
      payment: '30/70',
    })
    expect(revisionDiff(v1, v2).map((r) => [r.no, r.field, r.v1, r.v2, r.delta])).toEqual([
      ['1', 'Unit price 6316C3', 'USD 98.00', 'USD 91.50', '−6.6%'],
      ['2', 'Unit price 22220E1K', 'USD 318.00', 'USD 305.00', '−4.1%'],
      ['1', 'Lead time', '6 weeks', '4 weeks', '−2 wk'],
      ['—', 'Incoterm', 'FOB Qingdao', 'CIF Jebel Ali', 'changed'],
      ['—', 'Validity', '30 days', '45 days', '+15 d'],
      ['—', 'Payment', '100% advance', '30/70', 'changed'],
    ])
  })
  it('nothing changed → no rows; a rise is +', () => {
    const a = side({ lines: [line('A', '10', null, null)] })
    expect(revisionDiff(a, a)).toEqual([])
    expect(pctChange('10', '11')).toBe('+10.0%')
    expect(pctChange('0', '11')).toBe('changed')
  })
})
