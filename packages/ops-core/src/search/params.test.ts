import { describe, expect, it } from 'vitest'
import { canonicalise, fromSearchRecord, fromTypedQuery, toSearchQuery } from './params'

describe('search params (board 209)', () => {
  it('round-trips through the URL', () => {
    const p = fromSearchRecord({
      q: 'bearings',
      type: ['quotation', 'enquiry'],
      dateFrom: '2026-01-01',
      mailbox: 'sales',
      minValue: '50000',
      currency: 'USD',
    })
    const back = fromSearchRecord(
      Object.fromEntries(
        [...new URLSearchParams(toSearchQuery(p))].reduce((m, [k, v]) => {
          const cur = m.get(k)
          m.set(k, cur === undefined ? v : Array.isArray(cur) ? [...cur, v] : [cur, v])
          return m
        }, new Map<string, string | string[]>())
      )
    )
    expect(canonicalise(back)).toBe(canonicalise(p))
  })

  it('is stable: order, duplicates and the cursor do not matter', () => {
    const a = canonicalise({ q: 'x', type: ['order', 'enquiry', 'order'], cursor: '50' })
    const b = canonicalise({ type: ['enquiry', 'order'], q: 'x' })
    expect(a).toBe(b)
    expect(a).toBe('{"q":"x","type":["enquiry","order"]}')
  })

  it('drops what is not valid instead of failing', () => {
    expect(
      fromSearchRecord({ q: 'x', type: 'nonsense', mailbox: 'nobody', minValue: 'abc' })
    ).toEqual({ q: 'x' })
  })

  it('turns a question into filters', () => {
    expect(
      fromTypedQuery(
        {
          type: 'quotations',
          minValue: { amount: 50000, currency: 'USD' },
          dateFrom: '2026-01-01',
          limit: 10,
        },
        { clientId: '01938a52-7c4e-7aa0-9b1e-0123456789ab' },
        'quotes over 50k'
      )
    ).toEqual({
      q: '',
      type: ['quotation'],
      client: '01938a52-7c4e-7aa0-9b1e-0123456789ab',
      dateFrom: '2026-01-01',
      minValue: 50000,
      currency: 'USD',
    })
  })
})
