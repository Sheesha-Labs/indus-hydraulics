import { describe, expect, it } from 'vitest'
import { historyMedian, lowerToHistory, runPriceGuard, signedPct, type GuardInput } from './guard'

const base: GuardInput = {
  lines: [
    { lineNo: 2, partKey: 'P-2', unitSell: '516.46', currency: 'USD' },
    { lineNo: 8, partKey: 'P-8', unitSell: '4425.00', currency: 'AED' },
  ],
  historySameClient: [
    {
      partKey: 'P-2',
      unitPrice: '498.00',
      currency: 'USD',
      date: '2026-05-10',
      ref: 'Q-A',
      outcome: 'won',
    },
  ],
  historyOtherClients: [
    { partKey: 'P-8', unitPrice: '3750.00', currency: 'AED', date: '2026-04-01', ref: 'Q-B' },
  ],
  supplierValidity: [
    { lineNo: 2, validUntil: '2026-10-13', ref: 'SQ-1' },
    { lineNo: 8, validUntil: '2026-11-30', ref: 'SQ-2' },
  ],
  quotationValidUntil: '2026-10-23',
  thresholdPct: 25,
  lastPriceWarnPct: 2,
}

describe('runPriceGuard (board 155)', () => {
  it('last price to this client, other client, jump, validity; warnings counted, none blocks', () => {
    const r = runPriceGuard(base)
    const last = r.checks.find((c) => c.key === 'last_price_client')!
    expect(last).toMatchObject({ mark: 'warn', lineNo: 2, evidence: ['Q-A'] })
    expect(last.text).toBe(
      'Last price to this client: line 2 was USD 498.00 in May, now 516.46 (+3.7%)'
    )
    const other = r.checks.find((c) => c.key === 'other_clients')!
    expect(other.internalOnly).toBe(true)
    expect(other.mark).toBe('warn')
    const validity = r.checks.find((c) => c.key === 'supplier_validity')!
    expect(validity.text).toBe(
      '1 supplier price lapses before 23 Oct (up to 10 days early): line 2'
    )
    expect(validity.evidence).toEqual(['SQ-1'])
    // +18% on line 8 is within ±25%: one clear jump line
    const jump = r.checks.filter((c) => c.key === 'history_jump')
    expect(jump).toHaveLength(1)
    expect(jump[0]).toMatchObject({ mark: 'ok', lineNo: 8 })
    expect(jump[0]!.text).toBe('No unusual jump against history: largest +18% (line 8) within ±25%')
    expect(r.warnings).toBe(3)
  })

  it('within the last-price band is clear; a jump beyond the threshold warns per line', () => {
    const r = runPriceGuard({
      ...base,
      lines: [{ lineNo: 2, partKey: 'P-2', unitSell: '502.50', currency: 'USD' }],
      historyOtherClients: [
        { partKey: 'P-2', unitPrice: '380.00', currency: 'USD', date: '2026-01-01', ref: 'Q-C' },
      ],
      supplierValidity: [],
    })
    expect(r.checks.find((c) => c.key === 'last_price_client')!.mark).toBe('ok')
    // median of 498 and 380 = 439 → +14.5%: within 25
    expect(r.checks.find((c) => c.key === 'history_jump')!.mark).toBe('ok')
    const hi = runPriceGuard({
      ...base,
      lines: [{ lineNo: 2, partKey: 'P-2', unitSell: '700.00', currency: 'USD' }],
      supplierValidity: [],
    })
    expect(hi.checks.find((c) => c.key === 'history_jump')).toMatchObject({
      mark: 'warn',
      lineNo: 2,
    })
  })

  it('lost to a cheaper heard price', () => {
    const r = runPriceGuard({
      ...base,
      heardWinningPrice: [{ lineNo: 8, price: '3700.00', currency: 'AED', ref: 'note' }],
    })
    expect(r.checks.find((c) => c.key === 'lost_to_cheaper')!.text).toBe(
      'Line 8 was lost before to AED 3,700.00; now 4,425.00 (+19.6%)'
    )
  })

  it('board 155 option: lower line 8 to its history median, rounded, with the margin left', () => {
    expect(historyMedian(base.historyOtherClients, 'P-8', 'AED')).toBe('3750.0000')
    expect(
      historyMedian(
        [
          { partKey: 'x', unitPrice: '10', currency: 'AED', date: '1', ref: null },
          { partKey: 'x', unitPrice: '20', currency: 'AED', date: '2', ref: null },
        ],
        'x',
        'AED'
      )
    ).toBe('15.0000')
    expect(lowerToHistory('3748.20', '3262.50', { step: 5 })).toEqual({
      rate: '3750.00',
      marginPct: '13.0000',
    })
  })

  it('signedPct', () => {
    expect(signedPct('3.7064')).toBe('+3.7%')
    expect(signedPct('-1.24')).toBe('−1.2%')
    expect(signedPct('0.01')).toBe('0%')
  })
})
