import { describe, expect, it } from 'vitest'
import { buildDocumentChecklist, checklistProgress } from './checklist'

const base = {
  clientPoDocumentClause:
    'Documents required: EN 10204 3.1 mill test certificates and certificate of origin.',
  presetDocumentsClauses: ['Hydrostatic test report per valve'],
  shipments: [{ label: 'A', mode: 'air_consolidation' }],
  supplierPos: [{ id: 'po1', shipmentLabels: ['A'] }],
  incoterm: 'DAP',
  vatTreatment: 'standard' as const,
}
const kinds = (r: ReturnType<typeof buildDocumentChecklist>) =>
  r.map((x) => `${x.issuer}:${x.documentKind}${x.shipmentLabel ? `:${x.shipmentLabel}` : ''}`)

describe('buildDocumentChecklist', () => {
  it('supplier documents and named certificates per PO, freight by mode and terms, Indus documents', () => {
    const r = buildDocumentChecklist(base)
    expect(kinds(r)).toEqual([
      'supplier:supplier_invoice',
      'supplier:supplier_packing_list',
      'supplier:mill_test_certificate',
      'supplier:certificate_of_origin',
      'supplier:test_report',
      'freight:air_waybill',
      'freight:insurance_certificate',
      'freight:customs_declaration',
      'indus:packing_list',
      'indus:delivery_note',
      'indus:tax_invoice',
      'indus:client_document_pack',
    ])
    expect(r.find((x) => x.documentKind === 'mill_test_certificate')).toMatchObject({
      clientRequired: true,
      sourceClause: base.clientPoDocumentClause,
    })
    expect(r.find((x) => x.documentKind === 'test_report')).toMatchObject({
      clientRequired: false,
      sourceClause: 'Hydrostatic test report per valve',
    })
  })

  it('sea uses a bill of lading; EXW has no insurance; zero-rated adds the exit certificate; per shipment when split', () => {
    const r = buildDocumentChecklist({
      ...base,
      clientPoDocumentClause: null,
      presetDocumentsClauses: [],
      incoterm: 'EXW',
      vatTreatment: 'zero_rated',
      shipments: [
        { label: 'A', mode: 'sea_lcl' },
        { label: 'B', mode: 'road' },
      ],
      supplierPos: [
        { id: 'po1', shipmentLabels: ['A', 'B'] },
        { id: 'po2', shipmentLabels: [] },
      ],
    })
    expect(kinds(r).filter((k) => k.startsWith('freight'))).toEqual([
      'freight:bill_of_lading:A',
      'freight:customs_declaration:A',
      'freight:exit_certificate:A',
      'freight:customs_declaration:B',
      'freight:exit_certificate:B',
    ])
    expect(kinds(r).filter((k) => k.startsWith('supplier'))).toEqual([
      'supplier:supplier_invoice:A',
      'supplier:supplier_packing_list:A',
      'supplier:supplier_invoice:B',
      'supplier:supplier_packing_list:B',
      'supplier:supplier_invoice:A',
      'supplier:supplier_packing_list:A',
    ])
  })

  it('no shipment yet still plans one; progress counts ready rows', () => {
    const r = buildDocumentChecklist({ ...base, shipments: [], incoterm: null, vatTreatment: null })
    expect(kinds(r)).toContain('freight:air_waybill')
    expect(
      checklistProgress([
        { status: 'received' },
        { status: 'generated' },
        { status: 'awaited' },
        { status: 'not_applicable' },
      ])
    ).toEqual({ ready: 3, total: 4 })
  })
})
