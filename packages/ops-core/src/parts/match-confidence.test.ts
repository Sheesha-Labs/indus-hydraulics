import { describe, expect, it } from 'vitest'
import { classifyMatch, scoreCatalogueCandidate } from './match-confidence'

describe('catalogue match confidence (board 59)', () => {
  it('scores each path', () => {
    expect(
      scoreCatalogueCandidate('X', { method: 'mpn_exact', brandName: 'X' }).confidencePct
    ).toBe(100)
    expect(
      scoreCatalogueCandidate('Y', { method: 'mpn_exact', brandName: 'X' }).confidencePct
    ).toBe(95)
    expect(
      scoreCatalogueCandidate(null, { method: 'variant_exact', brandName: 'X' }).confidencePct
    ).toBe(98)
    expect(
      scoreCatalogueCandidate(null, {
        method: 'cross_ref',
        brandName: 'X',
        crossRefCompatibility: 'direct',
      }).confidencePct
    ).toBe(90)
    expect(
      scoreCatalogueCandidate(null, {
        method: 'cross_ref',
        brandName: 'X',
        crossRefCompatibility: 'compatible',
      }).confidencePct
    ).toBe(75)
    expect(
      scoreCatalogueCandidate(null, { method: 'trigram', brandName: null, similarity: 0.97 })
        .confidencePct
    ).toBe(85)
    const off = scoreCatalogueCandidate('Other', { method: 'variant_exact', brandName: 'X' })
    expect(off.confidencePct).toBe(83)
    expect(off.reasons).toContain('Brand differs')
  })
  it('classifies on the threshold boundary', () => {
    expect(classifyMatch(80, 80)).toBe('matched')
    expect(classifyMatch(79.9, 80)).toBe('to_check')
    expect(classifyMatch(null, 80)).toBe('no_match')
    expect(classifyMatch(0, 80)).toBe('no_match')
  })
})
