import { describe, expect, it } from 'vitest'
import {
  includedFlag,
  parseHsCode,
  parseLeadTime,
  parseValidity,
  parseVolumeM3,
  parseWeightKg,
} from './terms'

const anchor = new Date('2026-11-18T00:00:00Z')

describe('quote terms read by code', () => {
  it.each([
    ['Ex-stock', 0, 'ex_stock'],
    ['in stock Jebel Ali', 0, 'ex_stock'],
    ['6-8 weeks', 56, 'production'],
    ['4 wks', 28, 'production'],
    ['10 working days', 14, 'production'],
    ['21 days', 21, 'production'],
    ['2 months', 60, 'production'],
    ['ASAP', null, 'unknown'],
    ['', null, 'unknown'],
  ] as const)('lead time %s', (t, days, stock) => {
    expect(parseLeadTime(t)).toEqual({ days, stock })
  })

  it('validity in days or until a date', () => {
    expect(parseValidity('30 days', anchor)).toEqual({ days: 30, until: null })
    expect(parseValidity('Validity: 2 weeks', anchor)).toEqual({ days: 14, until: null })
    expect(parseValidity('valid until 15 Dec 2026', anchor)).toEqual({
      days: null,
      until: '2026-12-15',
    })
    expect(parseValidity('firm', anchor)).toEqual({ days: null, until: null })
  })

  it.each([
    ['Packing included', true],
    ['Freight extra at actuals', false],
    ['not included', false],
    ['FOC', true],
    ['standard export packing', null],
  ] as const)('included %s', (t, v) => {
    expect(includedFlag(t)).toBe(v)
  })

  it('weight, volume and HS', () => {
    expect(parseWeightKg('12,5 kg', 'comma')).toBe('12.5')
    expect(parseWeightKg('1.2 t', 'dot')).toBe('1200')
    expect(parseWeightKg('approx 40', 'dot')).toBeNull()
    expect(parseVolumeM3('0.04 m³', 'dot')).toBe('0.04')
    expect(parseVolumeM3('0,04 cbm', 'comma')).toBe('0.04')
    expect(parseHsCode('HS 8482.10.00')).toBe('8482.10.00')
    expect(parseHsCode('848210')).toBe('848210')
    expect(parseHsCode('84')).toBeNull()
  })
})
