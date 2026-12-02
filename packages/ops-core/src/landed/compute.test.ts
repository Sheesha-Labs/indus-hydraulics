import { describe, expect, it } from 'vitest'
import { computeLanded, landedInputsKey, sellAt } from './compute'
import { allocateFreight } from './freight'
import type { LandedFallbacks, LandedInput, RateCard } from './types'

/** The `landed.defaults` seed (C38): passed in, never read from a constant inside the engine. */
const FALLBACKS: LandedFallbacks = {
  freightPct: '4',
  insurancePct: '0.5',
  dutyPct: '5',
  bankPct: '1',
}

const kinds = (r: ReturnType<typeof computeLanded>) =>
  Object.fromEntries(r.components.map((c) => [c.kind, [c.basis, c.amountAed, c.sourceText]]))

describe('computeLanded · board figures', () => {
  it('board 107 (C38): USD 2,650.00, insurance by the supplier, 4/5/1 fallbacks → 2,915.00; sell 3,312.50 at 12 %, 3,231.71 at 9.8 %', () => {
    const r = computeLanded(
      {
        supplierUnitPrice: '2650.00',
        supplierCurrency: 'USD',
        fxRateToAed: '3.6725',
        incoterm: 'FCA',
        qty: '1',
        insurance: { includedBySupplier: true },
        quotationFxToAed: '3.6725',
      },
      FALLBACKS
    )
    expect(r.landedUnitQuote).toBe('2915.00')
    expect(r.landedUnitAed).toBe('10705.34')
    expect(kinds(r)).toMatchObject({
      freight: ['default_pct', '389.2850', 'Default 4%'],
      insurance: ['data', '0.0000', 'Included in supplier price'],
      duty: ['default_pct', '486.6063', 'Default 5%'],
      bank_charges: ['default_pct', '97.3213', 'Default 1%'],
    })
    expect(r.warnings).toEqual(expect.arrayContaining(['missing_freight_data', 'missing_hs_code']))
    expect(sellAt(r.landedUnitQuote!, '12')).toBe('3312.50')
    expect(sellAt(r.landedUnitQuote!, '9.8')).toBe('3231.71')
  })

  it('board 149: EUR 1,620.00 × 3.9810 = 6,449.22; freight 612, insurance 7, duty 323, bank 45, inspection 80 → AED 7,516', () => {
    const card: RateCard = {
      id: 'rc-1',
      label: 'forwarder rate card Oct 2026',
      mode: 'sea_lcl',
      ratePerKg: '17',
      currency: 'AED',
      fxToAed: '1',
    }
    const r = computeLanded(
      {
        supplierUnitPrice: '1620.00',
        supplierCurrency: 'EUR',
        fxRateToAed: '3.9810',
        incoterm: 'FCA',
        qty: '1',
        // 36 kg at AED 17/kg = 612 (the board draws 38 kg at a rate it does not print).
        weightKgPerUnit: '36',
        hsCode: '8481.80',
        dutyPct: '5',
        freight: { rateCards: [card], origin: 'Origin port', destination: 'Delivery point' },
        insurance: { pct: '0.1' },
        bank: { perUnitAed: '45', sourceText: 'TT fee spread over order, history of 4 POs' },
        inspection: {
          perVisitAed: '640',
          unitsPerVisit: 8,
          sourceText: 'Third-party ITP, AED 640 per visit / 8 units',
        },
      },
      FALLBACKS
    )
    expect(r.convertedUnitAed).toBe('6449.2200')
    expect(kinds(r)).toMatchObject({
      freight: ['data', '612.0000', expect.stringContaining('forwarder rate card Oct 2026')],
      insurance: ['data', '7.0612', '0.1% of CIF, policy rate'],
      duty: ['data', '322.4610', 'HS 8481.80, 5% GCC tariff'],
      bank_charges: ['data', '45.0000', expect.any(String)],
      inspection: ['data', '80.0000', expect.any(String)],
    })
    expect(r.landedUnitAed).toBe('7515.74')
    expect(Math.round(Number(r.landedUnitAed))).toBe(7516)
    expect(r.components.every((c) => c.basis === 'data')).toBe(true)
    expect(r.warnings).toEqual([])
  })
})

describe('computeLanded · rules', () => {
  const base: LandedInput = {
    supplierUnitPrice: '100',
    supplierCurrency: 'EUR',
    fxRateToAed: '4',
    incoterm: 'EXW',
    qty: '4',
  }

  it('with no data at all every fallback stands in: landed = converted × 1.105', () => {
    const r = computeLanded(base, FALLBACKS)
    expect(r.landedUnitAed).toBe('442.00')
    expect(r.components.map((c) => [c.kind, c.basis])).toEqual([
      ['freight', 'default_pct'],
      ['insurance', 'default_pct'],
      ['duty', 'default_pct'],
      ['bank_charges', 'default_pct'],
    ])
    expect(r.landedLineAed).toBe('1768.00')
  })

  it('fallbacks are inputs: other percentages give other figures', () => {
    const r = computeLanded(base, {
      freightPct: '10',
      insurancePct: '0',
      dutyPct: '0',
      bankPct: '0',
    })
    expect(r.landedUnitAed).toBe('440.00')
  })

  it('an override wins over data and says who and why; without it the data comes back', () => {
    const withData: LandedInput = { ...base, bank: { perUnitAed: '3', sourceText: 'TT history' } }
    const o = computeLanded(
      {
        ...withData,
        overrides: [{ kind: 'bank_charges', amountAed: '9', by: 'KB', reason: 'two TTs' }],
      },
      FALLBACKS
    )
    expect(kinds(o).bank_charges).toEqual(['override', '9.0000', 'Override · KB · two TTs'])
    expect(o.components.find((c) => c.kind === 'bank_charges')).toMatchObject({
      overriddenBy: 'KB',
      overrideReason: 'two TTs',
    })
    expect(kinds(computeLanded(withData, FALLBACKS)).bank_charges).toEqual([
      'data',
      '3.0000',
      'TT history',
    ])
  })

  it('MOQ waste: MOQ 10 for a need of 4 spreads 6 extra units over the 4', () => {
    const r = computeLanded(
      { ...base, supplierCurrency: 'AED', fxRateToAed: '1', moq: '10' },
      FALLBACKS
    )
    expect(r.moqWasteAed).toBe('600.00')
    expect(r.components.find((c) => c.sourceText.startsWith('MOQ waste'))?.amountAed).toBe(
      '150.0000'
    )
    expect(r.warnings).toContain('moq_above_qty')
  })

  it('a C or D Incoterm carries freight (and CIF insurance) in the price; DDP carries duty', () => {
    expect(kinds(computeLanded({ ...base, incoterm: 'CIF' }, FALLBACKS))).toMatchObject({
      freight: ['data', '0.0000', 'Included in supplier price (CIF)'],
      insurance: ['data', '0.0000', 'Included in supplier price'],
    })
    expect(kinds(computeLanded({ ...base, incoterm: 'DDP' }, FALLBACKS)).duty).toEqual([
      'data',
      '0.0000',
      'Included in supplier price (DDP)',
    ])
  })

  it('a lesson switches the freight mode when the lead time is short, and says so', () => {
    const sea: RateCard = {
      id: 'sea',
      label: 'sea card',
      mode: 'sea_lcl',
      ratePerKg: '2',
      currency: 'AED',
      fxToAed: '1',
    }
    const air: RateCard = {
      id: 'air',
      label: 'air card',
      mode: 'air_consolidation',
      ratePerKg: '20',
      currency: 'AED',
      fxToAed: '1',
    }
    const input: LandedInput = {
      ...base,
      weightKgPerUnit: '10',
      leadWeeks: 8,
      freight: { rateCards: [sea, air] },
      lessons: [
        {
          lessonId: 'l1',
          text: 'air freight for valve trims under 12 weeks',
          freightMode: 'air_consolidation',
          whenLeadWeeksUnder: 12,
        },
      ],
    }
    const r = computeLanded(input, FALLBACKS)
    const f = r.components.find((c) => c.kind === 'freight')!
    expect([f.amountAed, f.rateCardId, f.lessonId]).toEqual(['200.0000', 'air', 'l1'])
    expect(f.sourceText).toContain('Lesson: air freight for valve trims under 12 weeks')
    expect(r.freightMode).toBe('air_consolidation')
    const slow = computeLanded({ ...input, leadWeeks: 14 }, FALLBACKS)
    expect(slow.components.find((c) => c.kind === 'freight')!.amountAed).toBe('20.0000')
  })

  it('the inputs key ignores key order and changes with any input', () => {
    const a = landedInputsKey({ ...base, moq: '5' }, FALLBACKS)
    const b = landedInputsKey({ moq: '5', ...base }, FALLBACKS)
    expect(a).toBe(b)
    expect(landedInputsKey({ ...base, moq: '6' }, FALLBACKS)).not.toBe(a)
  })
})

describe('allocateFreight', () => {
  const card: RateCard = {
    id: 'c',
    label: 'card',
    mode: 'sea_lcl',
    ratePerKg: '1',
    minCharge: '1000',
    currency: 'AED',
    fxToAed: '1',
  }

  it('shares a minimum charge pro rata by chargeable weight; the cents sum exactly', () => {
    const a = allocateFreight(
      [
        { key: 'a', qty: '1', weightKgPerUnit: '100' },
        { key: 'b', qty: '3', weightKgPerUnit: '100' },
        { key: 'c', qty: '1', weightKgPerUnit: '200' },
      ],
      card
    )!
    // 600 kg × AED 1 = 600 < minimum 1,000.
    expect(a.map((x) => x.lineAed)).toEqual(['166.67', '500.00', '333.33'])
    expect(a.reduce((s, x) => s + Math.round(Number(x.lineAed) * 100), 0)).toBe(100_000)
    expect(a[1]!.perUnitAed).toBe('166.6667')
  })

  it('volume decides when it is heavier: air counts 167 kg per cbm', () => {
    const air = { ...card, mode: 'air_consolidation' as const, minCharge: null }
    const [x] = allocateFreight(
      [{ key: 'x', qty: '1', weightKgPerUnit: '10', volumeCbmPerUnit: '0.1' }],
      air
    )!
    expect(x!.lineAed).toBe('16.70')
  })

  it('a peer without weight or volume leaves the shipment unallocated', () => {
    expect(allocateFreight([{ key: 'a', qty: '1' }], card)).toBeNull()
  })
})
