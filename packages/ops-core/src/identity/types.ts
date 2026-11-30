import { z } from 'zod'

/**
 * Types of the identifier check (ADR-13, S12-T01a). A deny term is one way a counterparty can be named; a finding
 * is one place a term was found in outgoing content. Plain data only: the server builds the facts, this module
 * scans.
 */
export const IDENTIFIER_KINDS = [
  'company_name',
  'alias',
  'domain',
  'email',
  'contact_name',
  'phone',
  'client_ref',
  'client_part_no',
  'site',
  'vessel',
  'project',
  'enquiry_ref',
  'supplier_name',
  'supplier_ref',
  'supplier_domain',
  'supplier_email',
  'rfq_ref',
  'cost',
  'margin',
  'internal_note',
] as const
export type IdentifierKind = (typeof IDENTIFIER_KINDS)[number]

export const SURFACES = [
  'subject',
  'body_text',
  'body_html',
  'attachment_text',
  'file_name',
  'pdf_meta',
  'office_meta',
  'image_exif',
  'query',
  'to',
  'cc',
] as const
export type Surface = (typeof SURFACES)[number]

export type MatchKind = 'exact' | 'ngram' | 'digits' | 'fuzzy' | 'homoglyph'

export interface IdentityTerm {
  /** As given (for the reason shown); matching uses its normalised forms. */
  term: string
  kind: IdentifierKind
  /** Fuzzy matching applies to names of at least this many letters (default 4); 0 turns it off. */
  minFuzzyLen?: number
}

export interface Finding {
  term: string
  kind: IdentifierKind
  where: Surface
  /** Up to 60 characters of the normalised text around the hit. */
  excerpt: string
  match: MatchKind
}

export type CheckDirection = 'to_supplier' | 'to_client' | 'query'

/** The words people use for each kind, for the panel and the blocking banner. */
export const IDENTIFIER_KIND_LABEL: Record<IdentifierKind, string> = {
  company_name: 'client name',
  alias: 'client name',
  domain: 'client domain',
  email: 'client email',
  contact_name: 'client contact',
  phone: 'client phone',
  client_ref: 'client reference',
  client_part_no: 'client part number',
  site: 'delivery site',
  vessel: 'vessel',
  project: 'project',
  enquiry_ref: 'enquiry reference',
  supplier_name: 'supplier name',
  supplier_ref: 'supplier reference',
  supplier_domain: 'supplier domain',
  supplier_email: 'supplier email',
  rfq_ref: 'RFQ reference',
  cost: 'supplier cost',
  margin: 'margin',
  internal_note: 'internal note',
}

const text = z.string().max(2_000_000)
const meta = z.record(z.string().max(200), z.string().max(100_000))

export const attachmentContentSchema = z.strictObject({
  fileName: z.string().min(1).max(500),
  text: text.optional(),
  pdfMeta: z
    .strictObject({
      title: z.string().optional(),
      author: z.string().optional(),
      subject: z.string().optional(),
      keywords: z.string().optional(),
      creator: z.string().optional(),
      producer: z.string().optional(),
      xmp: z.string().optional(),
    })
    .optional(),
  officeMeta: meta.optional(),
  exif: meta.optional(),
})
export type AttachmentContent = z.infer<typeof attachmentContentSchema>

export const checkSurfacesSchema = z.strictObject({
  subject: text.optional(),
  bodyText: text.optional(),
  bodyHtml: text.optional(),
  to: z.array(z.string().max(320)).optional(),
  cc: z.array(z.string().max(320)).optional(),
  query: text.optional(),
  attachments: z.array(attachmentContentSchema).max(50).optional(),
})
export type CheckSurfaces = z.infer<typeof checkSurfacesSchema>
