import { describe, expect, it } from 'vitest'
import { renderFixtures } from '../document/__fixtures__/kinds'
import type { EstimateDocument } from '../document/types'
import {
  buildClientQuotationView,
  isEstimateSnapshot,
  type ClientQuotationView,
} from './quotation-view'

/**
 * The online quotation's DTO (S18-T02, C36). A type-level and a run-time proof that no key of the view names a
 * supplier, cost, margin, landed figure, markup or internal note, and that the view reads only the issued
 * snapshot (the same table, totals and notes as the PDF), with the bank block left on the PDF.
 */
type Keys<T> = T extends readonly (infer U)[]
  ? Keys<U>
  : T extends object
    ? { [K in keyof T & string]: K | Keys<T[K]> }[keyof T & string]
    : never
type Banned = `${string}${
  | 'supplier'
  | 'Supplier'
  | 'cost'
  | 'Cost'
  | 'margin'
  | 'Margin'
  | 'landed'
  | 'Landed'
  | 'markup'
  | 'Markup'
  | 'internal'
  | 'Internal'}${string}`
// Compile-time: this line fails to type-check if any key of the view matches a banned word.
const noBannedKey: [Extract<Keys<ClientQuotationView>, Banned>] extends [never] ? true : false =
  true

const BANNED = /supplier|cost|margin|landed|markup|internal/i

function allKeys(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) for (const v of x) allKeys(v, out)
  else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) {
      out.push(k)
      allKeys(v, out)
    }
  return out
}

const quotation = renderFixtures().find((f) => f.name === 'quotation-c37')!.data as EstimateDocument

describe('client quotation view', () => {
  it('has no banned key, at compile time and at run time', () => {
    expect(noBannedKey).toBe(true)
    const view = buildClientQuotationView(quotation)
    expect(allKeys(view).filter((k) => BANNED.test(k))).toEqual([])
  })

  it('copies the issued table, totals and notes, and never the bank block', () => {
    const doc: EstimateDocument = {
      ...quotation,
      notes: [
        { label: 'Deviations', text: 'Line 2: material upgraded · Line 4: trim changed' },
        { label: 'Validity', text: 'This quotation is valid until 23 Oct 2026.' },
        { label: 'Payment', text: '30% advance, 70% within 30 days', part: 'terms' },
        { label: 'Bank', text: 'TEST BANK · AE00 0000 0000 0000 0000 000', part: 'bank' },
      ],
    }
    const view = buildClientQuotationView(doc)
    expect(view.table.rows).toHaveLength(doc.items.rows.filter((r) => r.flag !== 'gap').length)
    expect(view.totals.map((t) => t.value)).toEqual(doc.totals.map((t) => t.value))
    expect(view.totals.filter((t) => t.grand)).toHaveLength(1)
    expect(view.sections).toEqual([
      { label: 'Deviations', lines: ['Line 2: material upgraded', 'Line 4: trim changed'] },
      { label: 'Terms', lines: ['30% advance, 70% within 30 days'] },
    ])
    expect(view.validityNote).toBe('This quotation is valid until 23 Oct 2026.')
    expect(JSON.stringify(view)).not.toMatch(/TEST BANK|AE00/)
  })

  it('says the delivery column in full and marks pending rows', () => {
    const view = buildClientQuotationView(quotation)
    expect(view.table.cols).not.toContain('Wks')
    if (quotation.items.cols.includes('Wks')) expect(view.table.cols).toContain('Delivery')
    expect(view.table.rows.some((r) => r.pending)).toBe(
      quotation.items.rows.some((r) => r.flag === 'to-follow')
    )
  })

  it('prints a revision after the number', () => {
    expect(
      buildClientQuotationView({ ...quotation, no: 'INDUS/Q26941', revision: 'R2' }).number
    ).toBe('INDUS/Q26941-R2')
    const { revision: _r, ...base } = quotation
    expect(buildClientQuotationView({ ...base, no: 'INDUS/Q26941' }).number).toBe('INDUS/Q26941')
  })

  it('recognises an issued estimate snapshot only', () => {
    expect(isEstimateSnapshot(quotation)).toBe(true)
    expect(isEstimateSnapshot({})).toBe(false)
    expect(isEstimateSnapshot(null)).toBe(false)
    expect(isEstimateSnapshot({ ...quotation, kind: 'oa' })).toBe(false)
  })
})
