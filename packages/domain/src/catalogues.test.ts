import { describe, expect, it } from 'vitest'
import { CATALOGUES, catalogueTotals, getCatalogue } from './catalogues'

describe('catalogue registry', () => {
  it('quotes totals that match the edition', () => {
    const totals = catalogueTotals()
    expect(totals.constructions).toBe(27)
    expect(totals.partNumbers).toBe(3768)
    expect(totals.pages).toBe(365)
  })

  it('has unique slugs and file names', () => {
    expect(new Set(CATALOGUES.map((c) => c.slug)).size).toBe(CATALOGUES.length)
    expect(new Set(CATALOGUES.map((c) => c.fileName)).size).toBe(CATALOGUES.length)
  })

  it('finds a catalogue by slug and rejects an unknown one', () => {
    expect(getCatalogue('hose')?.edition).toBe('IH-HH-01')
    expect(getCatalogue('nope')).toBeUndefined()
  })
})
