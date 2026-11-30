import type { ClientIdentityFacts, SupplierIdentityFacts } from '@indus/ops-core'

/** "category: value" lines for the model's user turn (the facts behind the deny list, never in the cached prefix). */
export function factLines(
  direction: 'to_supplier' | 'to_client' | 'query',
  facts: ClientIdentityFacts | SupplierIdentityFacts
): string[] {
  const out: string[] = []
  const push = (label: string, values: readonly (string | null | undefined)[] | undefined) => {
    for (const v of values ?? []) if (v) out.push(`${label}: ${v}`)
  }
  if (direction === 'to_client') {
    const f = facts as SupplierIdentityFacts
    for (const s of f.suppliers ?? []) {
      push('supplier company', [s.name])
      push('supplier other name', s.aliases)
      push('supplier website', s.domains)
      push('supplier person', s.contactNames)
      push('supplier email', s.emails)
    }
    push('supplier quote reference', f.supplierRefs)
    push('RFQ reference', f.rfqRefs)
    push('internal note', f.internalNotes)
  } else {
    const f = facts as ClientIdentityFacts
    push('client company', [f.companyName])
    push('client other name', f.aliases)
    push('client website', f.domains)
    push('client person', f.contactNames)
    push('client email', f.emails)
    push('client reference', f.clientRefs)
    push('client part number or item code', f.clientPartNos)
    push('client site or delivery point', f.sites)
    push('client vessel', f.vessels)
    push('client project', f.projects)
    push('enquiry reference', [f.enquiryRef])
  }
  return out.slice(0, 200)
}
