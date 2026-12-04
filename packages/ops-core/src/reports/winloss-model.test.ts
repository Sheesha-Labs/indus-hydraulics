import { describe, expect, it } from 'vitest'
import {
  categoryRows,
  clientRows,
  lossReasons,
  winLossKpis,
  type WinLossRowWithClient,
} from './winloss-model'

const row = (o: Partial<WinLossRowWithClient>): WinLossRowWithClient => ({
  outcome: 'won',
  lostReason: null,
  daysToQuote: 2,
  ourTotal: 100,
  winning: null,
  priceGapPct: null,
  landed: null,
  tradeId: 't',
  value: 100,
  clientId: 'c1',
  clientName: 'Client one',
  ...o,
})
const ROWS = [
  row({ value: 300 }),
  row({ outcome: 'lost', lostReason: 'price', priceGapPct: -10, daysToQuote: 4 }),
  row({
    outcome: 'lost',
    lostReason: 'price',
    priceGapPct: -5,
    daysToQuote: 6,
    clientId: 'c2',
    clientName: 'Client two',
  }),
  row({ outcome: 'lapsed', clientId: 'c2', clientName: 'Client two' }),
  row({ outcome: 'open', clientId: 'c3', clientName: 'Client three', value: 50 }),
]

describe('win and loss figures', () => {
  it('KPIs as ratios of sums', () => {
    expect(winLossKpis(ROWS)).toEqual({
      decided: 4,
      won: 1,
      lost: 2,
      lapsed: 1,
      winRatePct: 25,
      wonValue: 300,
      decidedValue: 600,
      valueRatePct: 50,
      avgGapPct: -7.5,
      gapCount: 2,
      medianDays: 3,
      medianWon: 2,
      medianLost: 5,
    })
  })
  it('loss reasons in board order with zeros', () => {
    expect(lossReasons(ROWS).map((r) => [r.key, r.count])).toEqual([
      ['price', 2],
      ['lead_time', 0],
      ['went_direct_to_oem', 0],
      ['specification', 0],
      ['no_decision', 0],
      ['cancelled', 0],
    ])
  })
  it('categories and clients', () => {
    expect(
      categoryRows([
        { tradeId: 'a', tradeName: 'Valves', outcome: 'won', enquiries: 2, sell: 500 },
        { tradeId: 'a', tradeName: 'Valves', outcome: 'lost', enquiries: 2, sell: 300 },
        { tradeId: 'a', tradeName: 'Valves', outcome: 'open', enquiries: 1, sell: 100 },
      ])
    ).toEqual([
      {
        tradeId: 'a',
        name: 'Valves',
        quotes: 5,
        won: 2,
        decided: 4,
        winRatePct: 50,
        wonValue: 500,
      },
    ])
    const c = clientRows(ROWS)
    expect(c.map((x) => [x.name, x.quoted, x.won, x.winRatePct, x.mainLossReason])).toEqual([
      ['Client one', 2, 1, 50, 'Price'],
      ['Client two', 2, 0, 0, 'Price'],
      ['Client three', 1, 0, null, 'Open'],
    ])
  })
})
