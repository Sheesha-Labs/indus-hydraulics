import { describe, expect, it } from 'vitest'
import {
  arrivalVsClient,
  freightBudget,
  marginAfterFreight,
  normaliseFreightQuote,
  recommendFreight,
  usdPerUnit,
} from './freight'

const USD = '3.6725000000'
const all = {
  pickup: true,
  exportClearance: true,
  insurance: true,
  uaeCustoms: true,
  delivery: true,
}

describe('normaliseFreightQuote', () => {
  it('a complete EUR quote converts through AED at the day’s rate', () => {
    const r = normaliseFreightQuote({
      amount: '1000',
      currency: 'EUR',
      rate: { aedPerUnit: '4.0400000000', quoteUnit: 1 },
      usdAedPerUnit: USD,
      includes: all,
      cargoValueUsd: '8000',
      insurancePct: '0.3',
    })
    expect(r).toMatchObject({
      amountUsd: '1100.07',
      comparableUsd: '1100.07',
      added: [],
      incomplete: false,
    })
  })

  it('JPY is quoted per 100 units', () => {
    expect(usdPerUnit('JPY', { aedPerUnit: '2.4120000000', quoteUnit: 100 }, USD)).toBe(
      '0.0065677332'
    )
    const r = normaliseFreightQuote({
      amount: '150000',
      currency: 'JPY',
      rate: { aedPerUnit: '2.4120000000', quoteUnit: 100 },
      usdAedPerUnit: USD,
      includes: all,
      cargoValueUsd: null,
      insurancePct: '0.3',
    })
    expect(r.amountUsd).toBe('985.16')
  })

  it('missing insurance is priced at 0.3% of cargo value; other gaps from the rate card or not priced', () => {
    const r = normaliseFreightQuote({
      amount: '2000',
      currency: 'USD',
      rate: null,
      usdAedPerUnit: USD,
      includes: { pickup: true, exportClearance: true, insurance: false, uaeCustoms: null },
      cargoValueUsd: '25000',
      insurancePct: '0.3',
      componentRates: { uaeCustoms: '150' },
    })
    expect(r.added).toEqual([
      { component: 'insurance', usd: '75.00', basis: 'default_pct' },
      { component: 'uaeCustoms', usd: '150.00', basis: 'rate_card' },
      { component: 'delivery', usd: null, basis: 'not_priced' },
    ])
    expect(r).toMatchObject({ amountUsd: '2000.00', comparableUsd: '2225.00', incomplete: true })
  })

  it('an AED quote, and missing insurance without a cargo value, is not priced', () => {
    const r = normaliseFreightQuote({
      amount: '3672.5',
      currency: 'AED',
      rate: null,
      usdAedPerUnit: USD,
      includes: { ...all, insurance: false },
      cargoValueUsd: null,
      insurancePct: '0.3',
    })
    expect(r).toMatchObject({
      amountUsd: '1000.00',
      incomplete: true,
      added: [{ component: 'insurance', usd: null, basis: 'not_priced' }],
    })
  })
})

describe('arrival, budget, margin', () => {
  it('arrives from ETA or ready + transit; spare days against the client date', () => {
    expect(
      arrivalVsClient({
        readyDate: '2026-12-01',
        transitDays: 7,
        etaDate: null,
        requiredDeliveryDate: '2026-12-14',
      })
    ).toEqual({ arrives: '2026-12-08', spareDays: 6 })
    expect(
      arrivalVsClient({
        readyDate: '2026-12-01',
        transitDays: 30,
        etaDate: '2026-12-20',
        requiredDeliveryDate: '2026-12-14',
      })
    ).toEqual({ arrives: '2026-12-20', spareDays: -6 })
    expect(
      arrivalVsClient({
        readyDate: null,
        transitDays: 7,
        etaDate: null,
        requiredDeliveryDate: '2026-12-14',
      })
    ).toEqual({ arrives: null, spareDays: null })
    expect(
      arrivalVsClient({
        readyDate: '2026-12-01',
        transitDays: 7,
        etaDate: null,
        requiredDeliveryDate: null,
      })
    ).toEqual({ arrives: '2026-12-08', spareDays: null })
  })

  it('the budget is the estimate’s freight, else 4% of supplier cost', () => {
    expect(
      freightBudget({ estimateFreightAed: '7345', supplierCostAed: '100000', usdAedPerUnit: USD })
    ).toEqual({ usd: '2000.00', basis: 'estimate' })
    expect(
      freightBudget({ estimateFreightAed: '0', supplierCostAed: '91812.5', usdAedPerUnit: USD })
    ).toEqual({ usd: '1000.00', basis: 'fallback_4pct' })
    expect(
      freightBudget({ estimateFreightAed: null, supplierCostAed: null, usdAedPerUnit: USD })
    ).toEqual({ usd: null, basis: null })
  })

  it('margin on sell after freight, its delta and the 12% floor', () => {
    expect(
      marginAfterFreight({
        revenueAed: '100000',
        landedExFreightAed: '80000',
        freightAed: '5000',
        estimateMarginPct: '18',
      })
    ).toEqual({ pct: '15.00', deltaPct: '-3.00', floorBreach: false })
    expect(
      marginAfterFreight({
        revenueAed: '100000',
        landedExFreightAed: '85000',
        freightAed: '5000',
        estimateMarginPct: null,
      })
    ).toEqual({ pct: '10.00', deltaPct: null, floorBreach: true })
    expect(
      marginAfterFreight({
        revenueAed: '0',
        landedExFreightAed: '1',
        freightAed: '1',
        estimateMarginPct: null,
      })
    ).toEqual({ pct: '0.00', deltaPct: null, floorBreach: true })
  })
})

describe('recommendFreight', () => {
  const q = (
    id: string,
    usd: string,
    spare: number | null,
    valid: string | null,
    transit: number | null,
    incomplete = false
  ) => ({
    id,
    comparableUsd: usd,
    spareDays: spare,
    validUntil: valid,
    transitDays: transit,
    incomplete,
  })
  it('cheapest valid on-time quote; ties to the shorter transit', () => {
    expect(
      recommendFreight(
        [
          q('a', '1200', 4, null, 7),
          q('b', '900', -2, null, 30),
          q('c', '1200', 6, '2026-12-31', 5),
        ],
        '2026-12-03'
      )
    ).toEqual({ id: 'c', reasons: ['Cheapest of the quotes that arrive in time', '6 days spare'] })
  })
  it('an expired quote is never recommended; all expired, all late, none', () => {
    expect(
      recommendFreight(
        [q('a', '100', 4, '2026-12-01', 7), q('b', '900', null, null, null, true)],
        '2026-12-03'
      )
    ).toEqual({
      id: 'b',
      reasons: [
        'The only quote that arrives in time and is valid',
        'Some components are not priced',
      ],
    })
    expect(recommendFreight([q('a', '100', 4, '2026-12-01', 7)], '2026-12-03').reasons).toEqual([
      'Every quote has expired',
    ])
    expect(recommendFreight([q('a', '100', -1, null, 7)], '2026-12-03').reasons).toEqual([
      'Every quote arrives after the client’s date',
    ])
    expect(recommendFreight([], '2026-12-03')).toEqual({ id: null, reasons: ['No quotes yet'] })
  })
})
