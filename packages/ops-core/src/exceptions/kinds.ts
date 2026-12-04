/** S28 (boards 195-201): the order exception kinds and their route slugs (/orders/[ref]/exceptions/[slug]). */
export const EXCEPTION_KINDS = [
  { kind: 'collection', slug: 'collection', label: 'Ex-Dubai collection', board: 195 },
  { kind: 'inspection_failure', slug: 'failed-inspection', label: 'Failed inspection', board: 196 },
  { kind: 'supplier_issue', slug: 'cannot-deliver', label: 'Supplier can’t deliver', board: 197 },
  { kind: 'client_change', slug: 'client-change', label: 'Client changes or cancels', board: 198 },
  { kind: 'claim', slug: 'claim', label: 'Claim', board: 199 },
  {
    kind: 'supplier_documents',
    slug: 'supplier-documents',
    label: 'Supplier documents',
    board: 200,
  },
  { kind: 'reissue', slug: 'reissue', label: 'Cancel and reissue a document', board: 201 },
] as const
export type OrderExceptionKind = (typeof EXCEPTION_KINDS)[number]['kind']
export type ExceptionSlug = (typeof EXCEPTION_KINDS)[number]['slug']

export function kindFromSlug(slug: string): OrderExceptionKind | null {
  return EXCEPTION_KINDS.find((k) => k.slug === slug)?.kind ?? null
}
export function slugFromKind(kind: OrderExceptionKind): ExceptionSlug {
  return EXCEPTION_KINDS.find((k) => k.kind === kind)!.slug
}
export function exceptionLabel(kind: OrderExceptionKind): string {
  return EXCEPTION_KINDS.find((k) => k.kind === kind)!.label
}
