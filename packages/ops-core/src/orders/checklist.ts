/**
 * The shipping document checklist (S26-T01, board 44). Pure: from the client PO's documents clause, the order's
 * shipments, its supplier POs, the freight mode and terms, and the VAT treatment, what has to exist before the goods
 * go and the client pack is built, and who issues each document.
 *   supplier  per supplier PO: commercial invoice, packing list, and the certificates the client PO names
 *   freight   per shipment: air waybill or bill of lading by mode, insurance certificate when Indus insures,
 *             customs declaration; exit certificate for a zero-rated export
 *   indus     per shipment: packing list, delivery note, tax invoice, client pack
 */
export type ChecklistIssuer = 'supplier' | 'freight' | 'indus'
export type ChecklistKind =
  | 'supplier_invoice'
  | 'supplier_packing_list'
  | 'mill_test_certificate'
  | 'certificate_of_origin'
  | 'test_report'
  | 'certificate_of_conformity'
  | 'air_waybill'
  | 'bill_of_lading'
  | 'insurance_certificate'
  | 'customs_declaration'
  | 'exit_certificate'
  | 'packing_list'
  | 'delivery_note'
  | 'tax_invoice'
  | 'client_document_pack'

export interface ChecklistRequirement {
  documentKind: ChecklistKind
  issuer: ChecklistIssuer
  shipmentLabel: string | null
  supplierPoId: string | null
  requiredCount: number
  clientRequired: boolean
  sourceClause: string | null
}

const CERTS: Array<{ kind: ChecklistKind; re: RegExp }> = [
  {
    kind: 'mill_test_certificate',
    re: /\b(mill\s*test|MTC|EN\s*10204|3\.1\b|3\.2\b|material\s+cert)/i,
  },
  {
    kind: 'certificate_of_origin',
    re: /\b(certificate\s+of\s+origin|C\.?O\.?O\.?\b|country\s+of\s+origin\s+cert)/i,
  },
  { kind: 'test_report', re: /\b(test\s+report|hydro(static)?\s*test|pressure\s+test)/i },
  {
    kind: 'certificate_of_conformity',
    re: /\b(certificate\s+of\s+conformity|C\.?O\.?C\.?\b|conformance)/i,
  },
]
/** Incoterms under which the seller (Indus) insures the main carriage. */
const INDUS_INSURES = ['CIF', 'CIP', 'DAP', 'DPU', 'DDP']

export function buildDocumentChecklist(i: {
  clientPoDocumentClause: string | null
  presetDocumentsClauses: readonly string[]
  shipments: ReadonlyArray<{ label: string; mode: string | null }>
  supplierPos: ReadonlyArray<{ id: string; shipmentLabels: readonly string[] }>
  incoterm: string | null
  vatTreatment: 'standard' | 'zero_rated' | 'mixed' | null
}): ChecklistRequirement[] {
  const clauses = [i.clientPoDocumentClause, ...i.presetDocumentsClauses].filter(
    (c): c is string => !!c?.trim()
  )
  const named = CERTS.flatMap((c) => {
    const hit = clauses.find((t) => c.re.test(t))
    return hit
      ? [
          {
            kind: c.kind,
            clause: hit,
            client: !!i.clientPoDocumentClause && c.re.test(i.clientPoDocumentClause),
          },
        ]
      : []
  })
  const ships = i.shipments.length ? i.shipments : [{ label: 'A', mode: null }]
  const split = ships.length > 1
  const req = (
    r: Omit<ChecklistRequirement, 'requiredCount'> & { requiredCount?: number }
  ): ChecklistRequirement => ({ requiredCount: 1, ...r })
  const out: ChecklistRequirement[] = []
  for (const po of i.supplierPos) {
    const labels = split
      ? po.shipmentLabels.length
        ? po.shipmentLabels
        : [ships[0]!.label]
      : [null]
    for (const label of labels) {
      out.push(
        req({
          documentKind: 'supplier_invoice',
          issuer: 'supplier',
          shipmentLabel: label,
          supplierPoId: po.id,
          clientRequired: false,
          sourceClause: null,
        })
      )
      out.push(
        req({
          documentKind: 'supplier_packing_list',
          issuer: 'supplier',
          shipmentLabel: label,
          supplierPoId: po.id,
          clientRequired: false,
          sourceClause: null,
        })
      )
      for (const n of named)
        out.push(
          req({
            documentKind: n.kind,
            issuer: 'supplier',
            shipmentLabel: label,
            supplierPoId: po.id,
            clientRequired: n.client,
            sourceClause: n.clause,
          })
        )
    }
  }
  const insures = !!i.incoterm && INDUS_INSURES.includes(i.incoterm.toUpperCase())
  for (const s of ships) {
    const label = split ? s.label : null
    const air = !!s.mode && /^air|courier/.test(s.mode)
    const sea = !!s.mode && s.mode.startsWith('sea')
    if (air || sea || !s.mode)
      out.push(
        req({
          documentKind: sea ? 'bill_of_lading' : 'air_waybill',
          issuer: 'freight',
          shipmentLabel: label,
          supplierPoId: null,
          clientRequired: false,
          sourceClause: null,
        })
      )
    if (insures)
      out.push(
        req({
          documentKind: 'insurance_certificate',
          issuer: 'freight',
          shipmentLabel: label,
          supplierPoId: null,
          clientRequired: false,
          sourceClause: null,
        })
      )
    out.push(
      req({
        documentKind: 'customs_declaration',
        issuer: 'freight',
        shipmentLabel: label,
        supplierPoId: null,
        clientRequired: false,
        sourceClause: null,
      })
    )
    if (i.vatTreatment === 'zero_rated' || i.vatTreatment === 'mixed')
      out.push(
        req({
          documentKind: 'exit_certificate',
          issuer: 'freight',
          shipmentLabel: label,
          supplierPoId: null,
          clientRequired: false,
          sourceClause: 'Zero-rated export: proof of exit',
        })
      )
    for (const k of [
      'packing_list',
      'delivery_note',
      'tax_invoice',
      'client_document_pack',
    ] as const)
      out.push(
        req({
          documentKind: k,
          issuer: 'indus',
          shipmentLabel: label,
          supplierPoId: null,
          clientRequired: k !== 'client_document_pack',
          sourceClause: null,
        })
      )
  }
  return out
}

/** "{ready} of {total} documents ready": received, generated or not applicable count as ready. */
export function checklistProgress(reqs: ReadonlyArray<{ status: string }>): {
  ready: number
  total: number
} {
  return {
    ready: reqs.filter((r) => ['received', 'generated', 'not_applicable'].includes(r.status))
      .length,
    total: reqs.length,
  }
}
