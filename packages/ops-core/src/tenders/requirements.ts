/**
 * Tender requirements (S32-T02, board 173): how the stored categories group on the page, the summary line under
 * the table, the evidence words and the key that keeps a re-read (an addendum) from duplicating a requirement.
 * Pure.
 */
export const REQUIREMENT_CATEGORIES = [
  'commercial',
  'technical',
  'form',
  'submission',
  'approved_makes',
  'other',
] as const
export type RequirementCategoryValue = (typeof REQUIREMENT_CATEGORIES)[number]

export const REQUIREMENT_STATUSES = ['ready', 'missing', 'in_progress', 'not_applicable'] as const
export type RequirementStatusValue = (typeof REQUIREMENT_STATUSES)[number]

export const EVIDENCE_KINDS = [
  'company_document',
  'supplier_certificates',
  'signed_by_owner',
  'approved_makes',
  'bid_pack',
  'none',
] as const
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number]

export type RequirementGroup = 'Commercial' | 'Technical' | 'Documents' | 'Compliance'

/** The four display groups over the stored enum. */
export const REQUIREMENT_GROUP: Readonly<Record<RequirementCategoryValue, RequirementGroup>> = {
  commercial: 'Commercial',
  technical: 'Technical',
  form: 'Documents',
  submission: 'Documents',
  approved_makes: 'Compliance',
  other: 'Compliance',
}

/** The word before the requirement on board 173 ("Commercial · Bid validity 90 days"). */
export const REQUIREMENT_PREFIX: Readonly<Record<RequirementCategoryValue, string | null>> = {
  commercial: 'Commercial',
  technical: 'Technical',
  form: null,
  submission: 'Submission',
  approved_makes: null,
  other: null,
}

export const REQUIREMENT_STATUS_WORD: Readonly<Record<RequirementStatusValue, string>> = {
  ready: 'Ready',
  missing: 'Missing',
  in_progress: 'In progress',
  not_applicable: 'N/A',
}

/** "8 requirements · 4 ready · 3 missing · 1 not applicable" (an empty count is left out). */
export function summaryLine(rows: ReadonlyArray<{ status: RequirementStatusValue }>): string {
  const n = (s: RequirementStatusValue) => rows.filter((r) => r.status === s).length
  const parts = [`${rows.length} requirement${rows.length === 1 ? '' : 's'}`]
  if (n('ready')) parts.push(`${n('ready')} ready`)
  if (n('in_progress')) parts.push(`${n('in_progress')} in progress`)
  if (n('missing')) parts.push(`${n('missing')} missing`)
  if (n('not_applicable')) parts.push(`${n('not_applicable')} not applicable`)
  return parts.join(' · ')
}

/** The evidence column's words. "Ready" for a company document on file. */
export function evidenceLabel(kind: EvidenceKind | null | undefined, onFile = false): string {
  switch (kind) {
    case 'company_document':
      return onFile ? 'Ready' : 'Company document'
    case 'supplier_certificates':
      return 'Supplier certs'
    case 'signed_by_owner':
      return 'Signed by the Owner'
    case 'approved_makes':
      return 'See Approved makes'
    case 'bid_pack':
      return 'Bid pack'
    default:
      return '—'
  }
}

/** The text a requirement is recognised by on a re-read: lower case, words only, single spaces. */
export function requirementKey(category: RequirementCategoryValue, text: string): string {
  const words = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
  return `${category}:${words}`
}

/** "Tender p.4", "Annex B p.2", "Annex D" (no page) from the document's short name. */
export function sourceLabel(docName: string, page: number | null): string {
  return page ? `${docName} p.${page}` : docName
}

/**
 * A short name for a tender document from its file name: "Annex B" from "Annex_B_Technical.pdf", "Forms" from
 * "Tender-Forms.docx", otherwise "Tender" for the main document and the file name's first words for the rest.
 */
export function shortDocName(filename: string, isMain: boolean): string {
  const base = filename.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_-]+/g, ' ')
  const annex = /\b(annex|annexure|appendix|schedule)\s*([a-z0-9]{1,3})\b/i.exec(base)
  if (annex) {
    const word = annex[1]!.toLowerCase().startsWith('app')
      ? 'Appendix'
      : annex[1]!.toLowerCase().startsWith('sch')
        ? 'Schedule'
        : 'Annex'
    return `${word} ${annex[2]!.toUpperCase()}`
  }
  if (/\bforms?\b/i.test(base)) return 'Forms'
  if (/\baddend(um|a)\b/i.test(base)) {
    const no = /\baddend(?:um|a)\s*(\d{1,2})/i.exec(base)?.[1]
    return no ? `Addendum ${no}` : 'Addendum'
  }
  if (isMain) return 'Tender'
  return base.split(/\s+/).slice(0, 3).join(' ') || 'Document'
}
