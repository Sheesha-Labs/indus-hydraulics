import { describe, expect, it } from 'vitest'
import { certificatePolicy } from './certificates'

const base = {
  setting: 'allow_maker' as const,
  makerBrand: 'Example Valve',
  supplierCompany: 'Sample Trading FZE',
}

describe('certificatePolicy', () => {
  it('a maker certificate passes under allow_maker; a supplier letterhead blocks', () => {
    expect(certificatePolicy({ ...base, issuerAsWritten: 'EXAMPLE VALVE S.p.A.' })).toBe('ok')
    expect(certificatePolicy({ ...base, issuerAsWritten: 'Sample Trading FZE, Jebel Ali' })).toBe(
      'blocked_supplier_letterhead'
    )
    expect(certificatePolicy({ ...base, issuerAsWritten: 'Third Testing Lab' })).toBe(
      'blocked_third_party'
    )
    expect(certificatePolicy({ ...base, issuerAsWritten: null })).toBe('ok')
  })
  it('block_all blocks any letterhead, even the maker', () => {
    expect(
      certificatePolicy({ ...base, setting: 'block_all', issuerAsWritten: 'Example Valve' })
    ).toBe('blocked_third_party')
    expect(certificatePolicy({ ...base, setting: 'block_all', issuerAsWritten: '' })).toBe('ok')
  })
  it('a supplier that is also the maker passes', () => {
    expect(
      certificatePolicy({
        ...base,
        supplierCompany: 'Example Valve Co',
        issuerAsWritten: 'Example Valve Co',
      })
    ).toBe('ok')
  })
})
