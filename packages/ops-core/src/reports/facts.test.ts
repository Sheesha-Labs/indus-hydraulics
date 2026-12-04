import { describe, expect, it } from 'vitest'
import { buildWinLossFacts, fallbackFacts, factsKey, type WinLossFactRow } from './facts'

const row = (o: Partial<WinLossFactRow>): WinLossFactRow => ({
  outcome: 'won',
  lostReason: null,
  daysToQuote: 2,
  ourTotal: 1000,
  winning: null,
  priceGapPct: null,
  landed: 800,
  tradeId: 't1',
  value: 1000,
  ...o,
})
const ROWS = [
  row({}),
  row({
    outcome: 'lost',
    lostReason: 'price',
    winning: 900,
    priceGapPct: -18.18,
    landed: 950,
    value: 1100,
    daysToQuote: 4,
  }),
  row({
    outcome: 'lost',
    lostReason: 'price',
    winning: 1000,
    priceGapPct: -10,
    landed: 900,
    value: 1100,
    daysToQuote: 6,
  }),
  row({ outcome: 'lapsed', value: 500 }),
  row({ outcome: 'open' }),
]
const TRADES = [
  { tradeId: 't1', tradeName: 'Valves', outcome: 'won' as const, enquiries: 3, sell: 3000 },
  { tradeId: 't1', tradeName: 'Valves', outcome: 'lost' as const, enquiries: 1, sell: 1000 },
  { tradeId: 't2', tradeName: 'Hoses', outcome: 'lost' as const, enquiries: 3, sell: 900 },
]

describe('win and loss facts', () => {
  const facts = buildWinLossFacts({
    rows: ROWS,
    trades: TRADES,
    currency: 'USD',
    marginsVisible: true,
  })
  const byId = new Map(facts.map((f) => [f.id, f]))

  it('has stable ids and the expected sentences', () => {
    expect(facts.map((f) => f.id)).toEqual([
      'outcome.counts',
      'winrate.count',
      'winrate.value',
      'loss.price.count',
      'loss.top',
      'gap.avg',
      'loss.price.landed_above',
      'category.best_rate',
      'category.lowest_rate',
      'category.top_value',
      'time.median',
    ])
    expect(byId.get('outcome.counts')!.text).toBe(
      '4 quotations were decided: 1 won, 2 lost, 1 lapsed'
    )
    expect(byId.get('winrate.count')!.values[0]).toEqual({ key: 'pct', value: 25, display: '25%' })
    expect(byId.get('gap.avg')!.values[1]).toEqual({ key: 'pct', value: -14.1, display: '−14.1%' })
    expect(byId.get('loss.price.landed_above')!.text).toBe(
      'On 1 of 2 price losses our landed cost alone was above the winning price'
    )
    expect(byId.get('category.best_rate')!.text).toBe(
      'Valves has the highest win rate: 75% of 4 decided'
    )
    expect(byId.get('time.median')!.text).toBe(
      'Median time to quote: 2 days on won, 5 days on lost'
    )
  })

  it('drops cost-derived facts for a masked scope', () => {
    const masked = buildWinLossFacts({
      rows: ROWS.map((r) => ({ ...r, landed: null })),
      trades: TRADES,
      currency: 'USD',
      marginsVisible: false,
    })
    expect(masked.some((f) => f.id === 'loss.price.landed_above')).toBe(false)
  })

  it('falls back to the two most significant facts and hashes stably', () => {
    expect(fallbackFacts(facts)).toEqual([
      'On 1 of 2 price losses our landed cost alone was above the winning price.',
      '2 losses were on price.',
    ])
    expect(factsKey(facts)).toBe(factsKey([...facts].reverse()))
  })
})
