import { describe, expect, it } from 'vitest'
import { dayAfter, isFxPublishingDay, pickLockRate, type RateRow } from './lock'
import { pageDate, parseCbuaeTable } from './parse-cbuae'
import { amountAtRate, amountOverRate, rateDiv, rateTrim } from './rate-decimal'
import { checkRates } from './sanity'
import { validityCoverage, validUntilOf } from './validity'

/** A hand-written page with an invented layout shaped like the Central Bank's rate table. */
const PAGE = `<html><body>
<div class="rates-head"><span>Last updated: 18-11-2026 16:00</span></div>
<table class="table">
  <thead><tr><th>Currency</th><th>Rate (AED)</th></tr></thead>
  <tbody>
    <tr><td><img src="x.svg"> US Dollar</td><td>3.6725</td></tr>
    <tr><td>Euro</td><td>3.981000</td></tr>
    <tr><td>Japanese Yen (100)</td><td>2.412000</td></tr>
    <tr><td>Pound Sterling</td><td>4.6512</td></tr>
    <tr><td>Chinese Yuan</td><td>0.5076</td></tr>
    <tr><td>Something else</td><td>9.99</td></tr>
  </tbody>
</table></body></html>`

const WEEKENDS = { default: [6, 0], byCountry: { AE: [6, 0] } }
const SETTINGS = { usdPeg: 3.6725, usdTolerance: 0.01, dayMoveMaxPct: 10 }

describe('parseCbuaeTable', () => {
  it('reads currencies by name, units from the label, per-1 rates at 10 places', () => {
    const t = parseCbuaeTable(PAGE)
    expect(t.rateDate).toBe('2026-11-18')
    expect(
      t.rows.map((r) => [r.currency, r.printedRate, r.quoteUnit, r.aedPerUnit, r.unitLabelled])
    ).toEqual([
      ['USD', '3.6725', 1, '3.6725000000', false],
      ['EUR', '3.981', 1, '3.9810000000', false],
      ['JPY', '2.412', 100, '0.0241200000', true],
      ['GBP', '4.6512', 1, '4.6512000000', false],
      ['CNY', '0.5076', 1, '0.5076000000', false],
    ])
  })
  it('page dates in three shapes', () => {
    expect(pageDate('Rates as on 18 Nov 2026')).toBe('2026-11-18')
    expect(pageDate('Date: 2026-11-18')).toBe('2026-11-18')
    expect(pageDate('nothing here')).toBeNull()
  })
  it('rate arithmetic keeps JPY exact', () => {
    expect(rateDiv('2.412', '100')).toBe('0.0241200000')
    expect(rateTrim('0.0241200000')).toBe('0.02412')
  })
})

describe('checkRates', () => {
  const rows = parseCbuaeTable(PAGE).rows
  it('passes a normal day', () => {
    const prev = new Map([
      ['USD', '3.6725'],
      ['EUR', '3.95'],
      ['JPY', '0.0240'],
    ])
    expect(checkRates(rows, prev, SETTINGS).every((v) => v.ok)).toBe(true)
  })
  it('USD off the peg fails', () => {
    const bad = rows.map((r) => (r.currency === 'USD' ? { ...r, aedPerUnit: '3.7000000000' } : r))
    expect(checkRates(bad, new Map(), SETTINGS)[0]).toMatchObject({ ok: false, reason: 'usd_peg' })
  })
  it('a 12 % EUR move fails', () => {
    const v = checkRates(rows, new Map([['EUR', '3.5500']]), SETTINGS).find(
      (x) => x.currency === 'EUR'
    )
    expect(v).toMatchObject({ ok: false, reason: 'day_move' })
  })
  it('JPY with no unit printed, ~100× the last per-1 rate, fails as unit_unclear', () => {
    const html = PAGE.replace('Japanese Yen (100)', 'Japanese Yen')
    const t = parseCbuaeTable(html)
    const v = checkRates(t.rows, new Map([['JPY', '0.02405']]), SETTINGS).find(
      (x) => x.currency === 'JPY'
    )
    expect(v).toMatchObject({ ok: false, reason: 'unit_unclear' })
  })
})

describe('pickLockRate', () => {
  const rates: RateRow[] = [
    { id: 'a', currency: 'USD', rateToAed: '3.6725', rateDate: '2026-11-13', source: 'cbuae' },
    { id: 'b', currency: 'USD', rateToAed: '3.6725', rateDate: '2026-11-13', source: 'manual' },
    {
      id: 'c',
      currency: 'EUR',
      rateToAed: '3.98',
      rateDate: '2026-11-01',
      source: 'cbuae_monthly',
    },
  ]
  const q = { holidays: [], weekends: WEEKENDS, maxAgeWorkingDays: 5 }
  it('a weekend quote date locks Friday’s Central Bank rate', () => {
    expect(pickLockRate(rates, { ...q, currency: 'USD', quoteDate: '2026-11-15' })).toEqual({
      kind: 'locked',
      rateId: 'a',
      rate: '3.6725',
      rateDate: '2026-11-13',
      source: 'cbuae',
    })
  })
  it('too old is stale', () => {
    expect(pickLockRate(rates, { ...q, currency: 'EUR', quoteDate: '2026-11-18' })).toMatchObject({
      kind: 'stale',
      ageWorkingDays: 13,
    })
  })
  it('no rate at all is stale; AED needs none', () => {
    expect(pickLockRate(rates, { ...q, currency: 'JPY', quoteDate: '2026-11-18' })).toEqual({
      kind: 'stale',
      latest: null,
      ageWorkingDays: null,
    })
    expect(pickLockRate(rates, { ...q, currency: 'AED', quoteDate: '2026-11-18' })).toEqual({
      kind: 'none_needed',
      rate: '1',
    })
  })
  it('publishing days', () => {
    expect(isFxPublishingDay('2026-11-18', [], WEEKENDS)).toBe(true)
    expect(isFxPublishingDay('2026-11-21', [], WEEKENDS)).toBe(false)
    expect(
      isFxPublishingDay(
        '2026-12-02',
        [{ country: 'AE', date: '2026-12-02', kind: 'public_holiday' }],
        WEEKENDS
      )
    ).toBe(false)
    expect(dayAfter('2026-11-30')).toBe('2026-12-01')
  })
})

describe('coverage (board 146)', () => {
  it.each([
    ['2026-12-14', '2026-12-10', 'covers', null],
    ['2026-11-30', '2026-12-10', 'early', 'Expires 10 days early'],
    ['2026-12-09', '2026-12-10', 'short', '1 day short'],
    [null, '2026-12-10', 'unknown', 'No date to compare'],
  ] as const)('valid %s vs decision %s → %s', (v, d, kind, label) => {
    const c = validityCoverage({ validUntil: v, decisionDate: d })
    expect(c.kind).toBe(kind)
    if (label) expect('label' in c ? c.label : null).toBe(label)
  })
  it('validity days from the quote date', () => {
    expect(validUntilOf('2026-11-14', 30)).toBe('2026-12-14')
    expect(validUntilOf(null, 30)).toBeNull()
  })
})

describe('amountAtRate / amountOverRate (S28)', () => {
  it('takes 10-place rates', () => {
    expect(amountAtRate('1620', '4.0845060000')).toBe('6616.8997')
    expect(amountAtRate('-10', '3.6725')).toBe('-36.7250')
    expect(amountOverRate('990', '3.6725000000')).toBe('269.5711')
    expect(() => amountOverRate('1', '0')).toThrow(/zero rate/)
  })
})
