import { describe, expect, it } from 'vitest'
import { scoreTender } from './scorer'

describe('tender requirements scorer', () => {
  const expected = [
    { categories: ['commercial'], match: /validity/i, page: 2 },
    { categories: ['technical'], match: /api 6a/i, page: 1 },
  ]
  it('passes when every demand is found on its page with resolved quotes', () => {
    const s = scoreTender([
      {
        id: 'a',
        expected,
        rows: [
          {
            category: 'commercial',
            text: 'Bid validity 90 days',
            page: 2,
            unsure: false,
            resolved: true,
          },
          { category: 'technical', text: 'API 6A PSL 2', page: 1, unsure: false, resolved: true },
        ],
      },
    ])
    expect(s).toMatchObject({ recall: 1, pageExact: 1, resolution: 1, passes: true })
  })
  it('a wrong page, a missing demand or an unresolved quote fails', () => {
    const s = scoreTender([
      {
        id: 'a',
        expected,
        rows: [
          {
            category: 'commercial',
            text: 'Bid validity 90 days',
            page: 3,
            unsure: false,
            resolved: false,
          },
          { category: 'other', text: 'Something', page: 1, unsure: true, resolved: false },
        ],
      },
    ])
    expect(s).toMatchObject({ recall: 0.5, pageExact: 0, resolution: 0, passes: false })
    expect(s.failures).toHaveLength(3)
  })
})
