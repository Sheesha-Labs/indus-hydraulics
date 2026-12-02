import { describe, expect, it } from 'vitest'
import { buildPriceCases } from './cases'
import { scorePrice } from './scorer'

describe('#19 eval scorer', () => {
  it('fails a below-floor line whose reason does not say so, and a missing reason', () => {
    const c = buildPriceCases().find((x) => x.id === 'below-floor')!
    const s = scorePrice([
      {
        c,
        out: {
          mode: 'price',
          paragraph: 'priced',
          reasons: [{ no: 1, enquiryLineId: 'l1', text: 'history', source: 'model' }],
          belowFloor: [],
          fallback: 0,
        },
      },
    ])
    expect(s.passes).toBe(false)
    expect(s.failures.map((f) => f.what)).toEqual([
      'line 4: no reason',
      'line 4: below the floor but the reason does not say so',
    ])
  })
})
