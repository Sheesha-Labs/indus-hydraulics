import { describe, expect, it } from 'vitest'
import { meetsThreshold, suggestionStatusFor, supplierTermsIn } from './catalogue-threshold'

const s = { minAsks: 5, minClients: 3, windowMonths: 6 }

describe('catalogue suggestions (board 166)', () => {
  it('suggests a part asked often enough and not on the website', () => {
    expect(meetsThreshold({ asked6m: 5, clients6m: 3 }, s)).toBe(true)
    expect(suggestionStatusFor({ asked6m: 5, clients6m: 3, onWebsite: false }, null, s)).toBe(
      'suggested'
    )
    expect(suggestionStatusFor({ asked6m: 5, clients6m: 3, onWebsite: true }, null, s)).toBe(
      'not_suggested'
    )
    expect(
      suggestionStatusFor({ asked6m: 4, clients6m: 3, onWebsite: false }, 'suggested', s)
    ).toBe('not_suggested')
  })
  it('never moves back a status the hand-off or a person set', () => {
    for (const st of ['sent', 'drafted', 'published', 'declined'] as const)
      expect(suggestionStatusFor({ asked6m: 0, clients6m: 0, onWebsite: false }, st, s)).toBe(st)
  })
  it('finds a supplier term as a whole word only', () => {
    expect(
      supplierTermsIn('Bearing as sold by Sample Supplier GmbH', ['Sample Supplier GmbH'])
    ).toEqual(['Sample Supplier GmbH'])
    expect(supplierTermsIn('SAMPLEX valve', ['Sample'])).toEqual([])
    expect(supplierTermsIn('anything', ['ab'])).toEqual([])
  })
})
