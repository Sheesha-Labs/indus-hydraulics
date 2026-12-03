import { describe, expect, it } from 'vitest'
import { parseReference } from './parse-reference'
import { lookupForms, refsFor, searchNorm } from './refs'

describe('refsFor (board 208)', () => {
  it('stores every form a person types, upper case', () => {
    expect(refsFor({ kind: 'enquiry', ref: 'ENQ-2026-0419', clientRef: 'po 77/b' })).toEqual([
      'ENQ-2026-0419',
      '2026-0419',
      'PO 77/B',
      'PO77B',
    ])
    expect(
      refsFor({
        kind: 'quotation',
        number: 'INDUS/Q26941-R2',
        baseNumber: 26941,
        revision: 2,
        clientRef: null,
      })
    ).toEqual(['INDUS/Q26941-R2', 'INDUS/Q26941', 'Q26941', '26941', 'Q26941-R2', '26941-R2'])
    expect(
      refsFor({
        kind: 'quotation',
        number: 'INDUS/Q26941',
        baseNumber: 26941,
        revision: 1,
        clientRef: null,
      })
    ).toEqual(['INDUS/Q26941', 'Q26941', '26941'])
    expect(refsFor({ kind: 'supplier_rfq', ref: 'IH-RFQ-2611-P04' })).toEqual([
      'IH-RFQ-2611-P04',
      'RFQ-2611-P04',
      '2611-P04',
    ])
    expect(refsFor({ kind: 'supplier_po', number: 'INDUS/PO10231-R1' })).toEqual([
      'INDUS/PO10231-R1',
      'PO10231-R1',
      '10231-R1',
    ])
    expect(refsFor({ kind: 'document', number: 'INDUS/INV10044-02' })).toEqual([
      'INDUS/INV10044-02',
      'INV10044-02',
      '10044-02',
    ])
    expect(refsFor({ kind: 'order', ref: 'SO-2402', clientPoNumber: 'PO-SCL-10001' })).toEqual([
      'SO-2402',
      'PO-SCL-10001',
      'POSCL10001',
    ])
    expect(
      refsFor({ kind: 'part', partNo: '6316-C3', partNoNorm: '6316C3', aliasTexts: ['6316 c3'] })
    ).toEqual(['6316-C3', '6316C3', '6316 C3'])
    expect(refsFor({ kind: 'claim', number: 'CL-2402-01' })).toEqual(['CL-2402-01'])
    expect(refsFor({ kind: 'contact', email: 'Buyer@Example.test' })).toEqual([
      'BUYER@EXAMPLE.TEST',
    ])
  })

  it('finds a record from any parsed spelling', () => {
    const stored = refsFor({
      kind: 'quotation',
      number: 'INDUS/Q26941-R2',
      baseNumber: 26941,
      revision: 2,
      clientRef: null,
    })
    for (const typed of ['q26941-r2', 'INDUS Q26941 R2', '26941-R2', 'Q 26941', 'indus/q26941']) {
      const p = parseReference(typed)!
      expect(
        lookupForms(typed, p.variants).some((f) => stored.includes(f)),
        typed
      ).toBe(true)
    }
    const rfq = refsFor({ kind: 'supplier_rfq', ref: 'IH-RFQ-2611-P04' })
    expect(
      lookupForms('ih rfq 2611 p04', parseReference('ih rfq 2611 p04')!.variants).some((f) =>
        rfq.includes(f)
      )
    ).toBe(true)
    const part = refsFor({ kind: 'part', partNo: '6316-C3', partNoNorm: '6316C3', aliasTexts: [] })
    expect(
      lookupForms('6316 C3', parseReference('6316 C3')!.variants).some((f) => part.includes(f))
    ).toBe(true)
  })

  it('normalises like ops.search_norm', () => {
    expect(searchNorm(' po-77/b ')).toBe('PO77B')
    expect(searchNorm('—')).toBeNull()
  })
})
