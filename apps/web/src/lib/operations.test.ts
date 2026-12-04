import { describe, expect, it } from 'vitest'
import { legacyQuotePdfRedirect, legacyQuoteRedirect, OPERATIONS_ORIGIN } from './operations'

describe('legacy quote links go to Indus Operations (S21)', () => {
  it('sends /quote/<code> to /q/legacy/<code> with only the token', () => {
    expect(
      legacyQuoteRedirect('/quote/RFQ-2026-0042', new URLSearchParams('token=abc.def&utm_source=x'))
    ).toBe(`${OPERATIONS_ORIGIN}/q/legacy/RFQ-2026-0042?token=abc.def`)
    expect(legacyQuoteRedirect('/quote/RFQ-2026-0042/', new URLSearchParams())).toBe(
      `${OPERATIONS_ORIGIN}/q/legacy/RFQ-2026-0042`
    )
  })
  it('leaves other paths alone', () => {
    expect(legacyQuoteRedirect('/quote', new URLSearchParams())).toBeNull()
    expect(legacyQuoteRedirect('/quote/submit', new URLSearchParams())).toBeNull()
    expect(legacyQuoteRedirect('/quote/a/b', new URLSearchParams())).toBeNull()
    expect(legacyQuoteRedirect('/quotes/RFQ-1', new URLSearchParams())).toBeNull()
  })
  it('sends the PDF to the legacy PDF route by RFQ code', () => {
    expect(legacyQuotePdfRedirect('RFQ-2026-0042', 'abc.def')).toBe(
      `${OPERATIONS_ORIGIN}/api/client/legacy/RFQ-2026-0042/pdf?token=abc.def`
    )
  })
})
