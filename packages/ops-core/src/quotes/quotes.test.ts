import { describe, expect, it } from 'vitest'
import { quoteLineConfidence, unsureShareOf, type QuoteLineEvidence } from './confidence'
import { readCurrency } from './currency'
import { piecesPer, toPerPiece } from './price-basis'
import { checkTotals } from './totals-check'

describe('toPerPiece (board 143 price ambiguity)', () => {
  it('per set of 2 → per piece, printed kept', () => {
    expect(
      toPerPiece({
        value: '1385',
        printed: '1.385,00',
        currency: 'EUR',
        basis: 'set',
        basisQty: '2',
      })
    ).toEqual({
      perPiece: '692.50',
      conversionNote: 'EUR 1.385,00 per set of 2 → 692.50 per piece',
      needsDecision: true,
    })
  })
  it('a pair is two pieces without a count', () => {
    expect(
      toPerPiece({ value: '50', printed: '50.00', currency: 'USD', basis: 'pair', basisQty: null })
        .perPiece
    ).toBe('25.00')
  })
  it('a set with no count needs a person', () => {
    const r = toPerPiece({
      value: '10',
      printed: '10',
      currency: null,
      basis: 'set',
      basisQty: null,
    })
    expect(r.perPiece).toBeNull()
    expect(r.needsDecision).toBe(true)
    expect(r.conversionNote).toBe('10 per set: pieces per set not stated')
  })
  it('per piece and unknown pass through; per metre is a unit, not a division', () => {
    expect(
      toPerPiece({ value: '7', printed: '7', currency: 'AED', basis: 'piece', basisQty: null })
    ).toEqual({ perPiece: '7', conversionNote: null, needsDecision: false })
    expect(
      toPerPiece({ value: '7', printed: '7', currency: 'AED', basis: 'metre', basisQty: null })
        .perPiece
    ).toBeNull()
  })
  it('piecesPer', () => {
    expect(piecesPer('reel', '100')).toBe('100')
    expect(piecesPer('reel', null)).toBeNull()
    expect(piecesPer('lot', null)).toBeNull()
  })
})

describe('readCurrency: from the document only', () => {
  it.each([
    ['USD', 'USD', 'iso'],
    ['Unit price (EUR)', 'EUR', 'iso'],
    ['€', 'EUR', 'symbol'],
    ['US$', 'USD', 'symbol'],
    ['Dhs', 'AED', 'symbol'],
    ['AED / Dhs', 'AED', 'iso'],
    ['RMB', 'CNY', 'symbol'],
    ['£', 'GBP', 'symbol'],
  ] as const)('%s → %s', (printed, ccy, how) => {
    expect(readCurrency(printed)).toEqual({ currency: ccy, how })
  })
  it('absent → null with a doubt, never from the country', () => {
    expect(readCurrency(null, { supplierCountry: 'AE' })).toEqual({
      currency: null,
      doubt: 'currency_absent',
      note: 'No currency is printed',
    })
    expect(readCurrency('Unit price', { supplierCountry: 'AE' }).currency).toBeNull()
  })
  it('a bare $ is ambiguous unless the supplier is in the US', () => {
    expect(readCurrency('$', { supplierCountry: 'IN' }).currency).toBeNull()
    expect(readCurrency('$', { supplierCountry: 'US' })).toEqual({ currency: 'USD', how: 'symbol' })
  })
  it('two currencies, or ¥ alone, are unclear', () => {
    expect(readCurrency('USD / EUR')).toMatchObject({ currency: null, doubt: 'currency_unclear' })
    expect(readCurrency('¥')).toMatchObject({ currency: null, doubt: 'currency_unclear' })
  })
  it('whole-word tokens only', () => {
    expect(readCurrency('ORDERS').currency).toBeNull()
    expect(readCurrency('US$').currency).toBe('USD')
  })
})

describe('checkTotals', () => {
  it('matches within 0.5 %', () => {
    const r = checkTotals(
      [
        { qty: '4', unitPrice: '96', lineTotal: '384' },
        { qty: '6', unitPrice: '268', lineTotal: '1608' },
      ],
      '1992'
    )
    expect(r).toMatchObject({ totalsMatch: true, sum: '1992.00', difference: '0.00' })
  })
  it('flags a line and a total that differ', () => {
    const r = checkTotals(
      [
        { qty: '4', unitPrice: '96', lineTotal: '3840' },
        { qty: '6', unitPrice: '268', lineTotal: '1608' },
      ],
      '2000'
    )
    expect(r.totalsMatch).toBe(false)
    expect(r.lineMismatches).toEqual([{ index: 0, expected: '384.00', printed: '3840' }])
  })
  it('nothing to check → null', () => {
    expect(
      checkTotals([{ qty: null, unitPrice: '1', lineTotal: null }], null).totalsMatch
    ).toBeNull()
  })
})

describe('quoteLineConfidence', () => {
  const base: QuoteLineEvidence = {
    kind: 'quoted',
    identity: 'exact',
    hasPartNo: true,
    qty: { span: 'exact', parsed: true },
    unitPrice: { span: 'exact', parsed: true },
    currencyKnown: true,
    uomFromHeader: false,
    doubts: [],
  }
  it.each<[string, Partial<QuoteLineEvidence>, string]>([
    ['all read', {}, 'sure'],
    ['fuzzy price span', { unitPrice: { span: 'fuzzy', parsed: true } }, 'likely'],
    ['scan page only', { identity: 'page_only' }, 'likely'],
    ['unit from heading', { uomFromHeader: true }, 'likely'],
    ['description only', { hasPartNo: false }, 'likely'],
    ['no qty printed', { qty: { span: 'none', parsed: false } }, 'likely'],
    ['price not found', { unitPrice: { span: 'unresolved', parsed: false } }, 'unsure'],
    ["price can't be read", { unitPrice: { span: 'exact', parsed: false } }, 'unsure'],
    ['currency unknown', { currencyKnown: false }, 'unsure'],
    ['doubt on price', { doubts: ['unitPrice'] }, 'unsure'],
    ['identity missing', { identity: 'unresolved' }, 'unsure'],
    [
      'regret needs no price',
      { kind: 'regret', unitPrice: { span: 'none', parsed: false }, currencyKnown: false },
      'sure',
    ],
  ])('%s → %s', (_n, patch, want) => {
    expect(quoteLineConfidence({ ...base, ...patch }).confidence).toBe(want)
  })
  it('unsure share', () => {
    expect(unsureShareOf(['sure', 'unsure', 'likely', 'unsure'])).toBe(0.5)
    expect(unsureShareOf([])).toBe(0)
  })
})
