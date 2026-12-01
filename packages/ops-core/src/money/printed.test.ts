import { describe, expect, it } from 'vitest'
import { div, toDecimalString } from './decimal'
import { parsePrintedDecimal, parsePrintedDocument } from './printed'

describe('parsePrintedDecimal (S15-T01a)', () => {
  it.each([
    ['1,385.00', 'dot', '1385'],
    ['1.385,00', 'comma', '1385'],
    ['EUR 1.385,00', 'ambiguous', '1385'],
    ['USD 96.00', 'ambiguous', '96'],
    ['AED 268.00', 'dot', '268'],
    ['0.075', 'dot', '0.075'],
    ['1 234,56', 'comma', '1234.56'],
    ['-12.50', 'dot', '-12.5'],
    ['007', 'dot', '7'],
    ['41200', 'ambiguous', '41200'],
    ['JPY 12800', 'ambiguous', '12800'],
  ] as const)('%s under %s → %s', (raw, conv, out) => {
    expect(parsePrintedDecimal(raw, conv)).toBe(out)
  })

  it.each([
    ['1.385', 'ambiguous'],
    ['abc', 'dot'],
    ['', 'dot'],
    ['12,3,4', 'comma'],
    ['0.123456', 'dot'],
  ] as const)('%s under %s → null, never a guess', (raw, conv) => {
    expect(parsePrintedDecimal(raw, conv)).toBeNull()
  })

  it('votes one convention for the document', () => {
    expect(parsePrintedDocument(['1.385,00', '2.400', '12,50'])).toEqual({
      convention: 'comma',
      parsed: ['1385', '2400', '12.5'],
    })
    expect(parsePrintedDocument(['1.385', null]).parsed).toEqual([null, null])
  })
})

describe('div', () => {
  it('rounds half away from zero at 4 dp', () => {
    expect(toDecimalString(div('1385', '2'), 2)).toBe('692.50')
    expect(toDecimalString(div('10', '3'), 4)).toBe('3.3333')
    expect(toDecimalString(div('-10', '3'), 4)).toBe('-3.3333')
    expect(() => div('1', '0')).toThrow(RangeError)
  })
})
