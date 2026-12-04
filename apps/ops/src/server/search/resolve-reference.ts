import 'server-only'
import { lookupForms, REFERENCE_KIND_LABEL, type ParsedReference } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'

/**
 * Resolving a typed reference (S31-T01, board 208): one indexed lookup of `search_document.refs` (GIN, refs && the
 * typed forms) returns the record's card; an Assistant action ref (A-yy-mm-dd-nnnn) reads assistant_action.ref. A
 * known format with no row is `notFound` (board 211's "not imported" state). Cards carry refs, titles and dates,
 * never a money figure, so nothing needs masking for a Helper.
 */
export interface RecordCard {
  kind: string
  kindLabel: string
  recordId: string
  ref: string
  title: string
  date: string | null
  href: string
}

export type Resolution =
  { found: true; cards: RecordCard[] } | { found: false; notFound: true; parsed: ParsedReference }

interface Row {
  kind: string
  recordId: string
  ref: string | null
  title: string
  occurredAt: Date | null
  enquiry_ref: string | null
  order_ref: string | null
  is_client: boolean | null
}

const KIND_LABEL: Readonly<Record<string, string>> = {
  enquiry: 'Enquiry',
  quotation: 'Quotation',
  supplier_rfq: 'Supplier RFQ',
  supplier_quote: 'Supplier quote',
  order: 'Order',
  supplier_po: 'Supplier PO',
  claim: 'Claim',
  company: 'Company',
  contact: 'Contact',
  part: 'Part',
  tender: 'Tender',
  document: 'Document',
}

export function hrefForCard(
  r: Pick<Row, 'kind' | 'recordId' | 'enquiry_ref' | 'order_ref' | 'is_client' | 'ref'>
): string {
  const enq = r.enquiry_ref ? `/enquiries/${r.enquiry_ref}` : null
  switch (r.kind) {
    case 'enquiry':
      return `/enquiries/${r.ref ?? r.recordId}`
    case 'quotation':
      return enq ? `${enq}/quotation` : '/quotations'
    case 'supplier_rfq':
      return enq ? `${enq}/rfqs` : '/enquiries'
    case 'supplier_quote':
      return enq ? `${enq}/compare` : '/enquiries'
    case 'tender':
      return enq ? `${enq}/tender` : '/enquiries'
    case 'order':
      return `/orders/${r.order_ref ?? r.ref ?? ''}`
    case 'supplier_po':
      return r.order_ref ? `/orders/${r.order_ref}/suppliers` : '/orders'
    case 'claim':
      return r.order_ref ? `/orders/${r.order_ref}/exceptions` : '/orders'
    case 'company':
    case 'contact':
      return r.is_client === false ? `/suppliers/${r.recordId}` : `/clients/${r.recordId}`
    case 'part':
      return `/parts/${r.recordId}`
    case 'document':
      return `/documents/${r.recordId}`
    default:
      return '/search'
  }
}

/** Cards for every record whose refs hold one of the forms, newest first (at most 10). */
export async function cardsForForms(forms: readonly string[]): Promise<RecordCard[]> {
  if (forms.length === 0) return []
  const rows = await opsDb.$queryRaw<Row[]>(Prisma.sql`
    SELECT s.kind::text AS kind, s."recordId"::text AS "recordId", s.refs[1] AS ref, s.title, s."occurredAt",
           e.ref AS enquiry_ref,
           CASE s.kind::text
             WHEN 'order' THEN (SELECT o.ref FROM ops."order" o WHERE o.id = s."recordId")
             WHEN 'supplier_po' THEN (SELECT o.ref FROM ops.supplier_po p JOIN ops."order" o ON o.id = p."orderId" WHERE p.id = s."recordId")
             WHEN 'claim' THEN (SELECT o.ref FROM ops.claim c JOIN ops."order" o ON o.id = c."orderId" WHERE c.id = s."recordId")
           END AS order_ref,
           CASE s.kind::text
             WHEN 'company' THEN (SELECT co."isClient" FROM ops.company co WHERE co.id = s."recordId")
             WHEN 'contact' THEN (SELECT co."isClient" FROM ops.contact ct JOIN ops.company co ON co.id = ct."companyId" WHERE ct.id = s."recordId")
           END AS is_client
      FROM ops.search_document s
      LEFT JOIN ops.enquiry e ON e.id = s."enquiryId"
     WHERE s.refs && ${[...forms]}::text[]
     ORDER BY s."occurredAt" DESC NULLS LAST
     LIMIT 10`)
  return rows.map((r) => ({
    kind: r.kind,
    kindLabel: KIND_LABEL[r.kind] ?? r.kind,
    recordId: r.recordId,
    ref: r.ref ?? '',
    title: r.title,
    date: r.occurredAt ? new Date(r.occurredAt).toISOString() : null,
    href: hrefForCard(r),
  }))
}

export async function resolveReference(
  parsed: ParsedReference,
  typed: string
): Promise<Resolution> {
  if (parsed.kind === 'assistant_action') {
    const a = await opsDb.assistantAction.findUnique({
      where: { ref: parsed.canonical },
      select: { id: true, ref: true, headline: true, createdAt: true },
    })
    return a
      ? {
          found: true,
          cards: [
            {
              kind: 'assistant_action',
              kindLabel: REFERENCE_KIND_LABEL.assistant_action,
              recordId: a.id,
              ref: a.ref,
              title: a.headline,
              date: a.createdAt.toISOString(),
              href: `/assistant/log?entry=${encodeURIComponent(a.ref)}`,
            },
          ],
        }
      : { found: false, notFound: true, parsed }
  }
  const cards = await cardsForForms(lookupForms(typed, parsed.variants))
  if (cards.length) return { found: true, cards }
  return { found: false, notFound: true, parsed }
}
