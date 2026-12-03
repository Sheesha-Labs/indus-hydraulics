import { describe, expect, it } from 'vitest'
import { catalogueSuggestionSchema, signSuggestion, verifySuggestion } from './catalogue-suggestion'

const SECRET = 'ops-website-signing-secret-tests'
const NOW = 1_800_000_000
const body = JSON.stringify({ suggestionId: '01890000-0000-7000-8000-000000000001' })

describe('catalogue suggestion signature', () => {
  it('verifies a fresh signature', () => {
    expect(
      verifySuggestion(body, String(NOW), signSuggestion(body, NOW, SECRET), SECRET, NOW + 10)
    ).toEqual({ ok: true })
  })
  it('refuses a bad signature, a changed body, a skewed time and junk', () => {
    const sig = signSuggestion(body, NOW, SECRET)
    expect(
      verifySuggestion(body, String(NOW), signSuggestion(body, NOW, 'other'), SECRET, NOW)
    ).toEqual({ ok: false, reason: 'bad_signature' })
    expect(verifySuggestion(`${body} `, String(NOW), sig, SECRET, NOW)).toEqual({
      ok: false,
      reason: 'bad_signature',
    })
    expect(verifySuggestion(body, String(NOW), sig, SECRET, NOW + 301)).toEqual({
      ok: false,
      reason: 'stale',
    })
    expect(verifySuggestion(body, String(NOW), sig, SECRET, NOW - 301)).toEqual({
      ok: false,
      reason: 'stale',
    })
    expect(verifySuggestion(body, null, sig, SECRET, NOW)).toEqual({
      ok: false,
      reason: 'malformed',
    })
    expect(verifySuggestion(body, String(NOW), 'zz', SECRET, NOW)).toEqual({
      ok: false,
      reason: 'malformed',
    })
  })
})

describe('catalogue suggestion type', () => {
  it('has no supplier-like field and refuses one', () => {
    const keys = Object.keys(catalogueSuggestionSchema.shape)
    expect(
      keys.filter((k) => /supplier|vendor|principal|source|cost|price|margin/i.test(k))
    ).toEqual([])
    const good = {
      suggestionId: '01890000-0000-7000-8000-000000000001',
      partNo: 'ABC-123',
      title: 'Hydraulic fitting',
      description: '',
      specs: { Size: '1/2"' },
      evidence: { asks: 3, clients: 2, months: 6 },
    }
    expect(catalogueSuggestionSchema.safeParse(good).success).toBe(true)
    expect(catalogueSuggestionSchema.safeParse({ ...good, supplier: 'x' }).success).toBe(false)
  })
})
