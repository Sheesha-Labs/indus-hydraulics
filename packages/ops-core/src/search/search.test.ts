import { describe, expect, it } from 'vitest'
import { formatAnswer } from './answer-templates'
import { describeQuery, groupAmount } from './describe'
import { answerQuerySchema, typedQuerySchema } from './query-schema'

describe('typed queries (board 208)', () => {
  it('validates every type and rejects anything else', () => {
    const ok = [
      {
        type: 'supplier_quotes_for_part',
        part: '6316-C3',
        includeEquivalents: true,
        sort: 'newest',
        limit: 2,
      },
      {
        type: 'quotations',
        client: 'Sample Client',
        minValue: { amount: 50000, currency: 'USD' },
        dateFrom: '2026-01-01',
        limit: 10,
      },
      { type: 'enquiries', stage: ['quoted'], limit: 5 },
      { type: 'orders', late: true, limit: 5 },
      { type: 'supplier_rfqs', awaitingReplyDays: 3, limit: 5 },
      { type: 'invoices', overdue: true, limit: 5 },
      { type: 'suppliers_for', trade: 'bearings', country: 'AE', limit: 5 },
      { type: 'price_history', part: '6316-C3', includeEquivalents: false, limit: 10 },
      { type: 'unsupported', reason: 'asks for a forecast' },
    ]
    for (const q of ok) expect(typedQuerySchema.safeParse(q).success, q.type).toBe(true)
    expect(typedQuerySchema.safeParse({ type: 'sql', text: 'select 1' }).success).toBe(false)
    expect(typedQuerySchema.safeParse({ type: 'orders', limit: 500 }).success).toBe(false)
    expect(answerQuerySchema.safeParse({ query: ok[0] }).success).toBe(true)
  })

  it('describes the query it ran in plain words', () => {
    expect(
      describeQuery(
        {
          type: 'supplier_quotes_for_part',
          part: '6316-C3',
          includeEquivalents: false,
          sort: 'newest',
          limit: 2,
        },
        { partForms: ['6316-C3', '6316C3', '6316 C3'] }
      )
    ).toBe('supplier quotes · part = 6316-C3 (incl. 6316C3, 6316 C3) · newest first · limit 2')
    expect(
      describeQuery(
        {
          type: 'quotations',
          client: 'sample',
          minValue: { amount: 50000, currency: 'USD' },
          dateFrom: '2026-01-01',
          limit: 10,
        },
        { client: { name: 'Sample Client LLC', aliases: ['SCL'] } }
      )
    ).toBe(
      'quotations · client = Sample Client LLC (+ SCL) · value ≥ USD 50,000 · date ≥ 1 Jan 2026 · limit 10'
    )
  })

  it('writes the answer from the rows', () => {
    const q = {
      type: 'supplier_quotes_for_part',
      part: '6316-C3',
      includeEquivalents: false,
      sort: 'newest',
      limit: 2,
    } as const
    expect(
      formatAnswer(q, [
        {
          ref: 'SQ-1',
          title: 'x',
          who: 'Example Valve Co',
          date: '2026-11-02',
          amount: { value: '48.5', currency: 'EUR' },
        },
      ])
    ).toBe('Last quoted by Example Valve Co, SQ-1, EUR 48.50, 2 Nov 2026.')
    expect(formatAnswer({ type: 'orders', late: true, limit: 5 }, [])).toBe('No orders match.')
    expect(
      formatAnswer(
        { type: 'orders', limit: 2 },
        [
          { ref: 'SO-0001', title: 'x' },
          { ref: 'SO-0002', title: 'y' },
        ],
        7
      )
    ).toBe('7 orders, the first 2: SO-0001; SO-0002.')
    expect(groupAmount('1234567.5', 2)).toBe('1,234,567.50')
  })
})
