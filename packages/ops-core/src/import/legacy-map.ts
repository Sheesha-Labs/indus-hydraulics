import { importConfidence, type ImportConfidence } from './confidence'
import { parseIndusQ } from '../zoho/indus-number'

/**
 * The old website admin's records as import candidates (S20-T02b, P07 "Previous website-admin records"). Pure
 * functions over synthetic-shaped rows read through the temporary ops_import role. Source keys are
 * `public.<table>:<id>`. The legacy enquiry and quote counters are not trustworthy (06 §5.1): numbering evidence
 * is per record, never per counter.
 */
export const legacyKey = (table: string, id: string) => `public.${table}:${id}`

export interface LegacyAccount {
  id: string
  code: string
  legalName: string
  displayName: string
  region: string | null
  taxId: string | null
  createdAt: string
  updatedAt: string
}
export interface LegacyAccountContact {
  id: string
  accountId: string
  email: string
  firstName: string
  lastName: string
  phone: string | null
  role: string | null
  isActive: boolean
}

export interface CompanyCandidatePayload {
  name: string
  legalName?: string | undefined
  type: 'client' | 'supplier' | 'forwarder' | 'not_a_company'
  domains: string[]
  country?: string | null
  trn?: string | null
  website?: string | null
  contacts: Array<{ name: string; email?: string; phone?: string; role?: string }>
  seen: { first: string | null; last: string | null }
  volume: { enquiries: number; rfqs: number; threads: number }
  zohoContactId?: string | null
}

const PERSONAL = new Set([
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'outlook.com',
  'yahoo.com',
  'icloud.com',
  'live.com',
  'aol.com',
  'msn.com',
  'proton.me',
  'protonmail.com',
  'yandex.com',
  'mail.ru',
  'qq.com',
  '163.com',
  '126.com',
  'rediffmail.com',
  'gmx.com',
])

export function isPersonalDomain(domain: string | null | undefined): boolean {
  return !!domain && PERSONAL.has(domain.toLowerCase())
}

export function domainOfEmail(email: string | null | undefined): string | null {
  const d = email?.split('@')[1]?.trim().toLowerCase()
  return d && d.includes('.') ? d : null
}

const NO_VOLUME = { enquiries: 0, rfqs: 0 } as const

export function mapLegacyAccount(
  a: LegacyAccount,
  contacts: readonly LegacyAccountContact[],
  volume: { enquiries: number; rfqs: number } = NO_VOLUME
): { payload: CompanyCandidatePayload; confidence: ImportConfidence; evidence: string[] } {
  const domains = [
    ...new Set(
      contacts
        .map((c) => domainOfEmail(c.email))
        .filter((d): d is string => !!d && !isPersonalDomain(d))
    ),
  ]
  const personalOnly = contacts.length > 0 && domains.length === 0
  return {
    payload: {
      name: a.displayName || a.legalName,
      ...(a.legalName && a.legalName !== a.displayName ? { legalName: a.legalName } : {}),
      type: 'client',
      domains,
      trn: a.taxId?.replace(/\s+/g, '') || null,
      contacts: contacts
        .filter((c) => c.isActive)
        .map((c) => ({
          name: [c.firstName, c.lastName].filter(Boolean).join(' ').trim(),
          email: c.email.toLowerCase(),
          ...(c.phone ? { phone: c.phone } : {}),
          ...(c.role ? { role: c.role } : {}),
        })),
      seen: { first: a.createdAt, last: a.updatedAt },
      volume: { enquiries: volume.enquiries, rfqs: volume.rfqs, threads: 0 },
    },
    // The old admin held the account as a customer on purpose: one source, plus a domain when there is one.
    confidence: importConfidence({
      personRecorded: true,
      domainMatch: domains.length > 0,
      personalDomain: personalOnly,
    }),
    evidence: [`Old admin account ${a.code}`],
  }
}

export interface LegacySupplier {
  id: string
  name: string
  domain: string | null
  website: string | null
  country: string | null
  kind: string | null
  status: string | null
  createdAt: string
  updatedAt: string
}
export interface LegacySupplierContact {
  id: string
  supplierId: string
  name: string | null
  role: string | null
  email: string | null
  phone: string | null
  evidenceUrl: string | null
  verifiedAt: string | null
}

export function mapLegacySupplier(
  s: LegacySupplier,
  contacts: readonly LegacySupplierContact[]
): { payload: CompanyCandidatePayload; confidence: ImportConfidence; evidence: string[] } {
  const domains = [
    ...new Set(
      [s.domain?.toLowerCase(), ...contacts.map((c) => domainOfEmail(c.email))].filter(
        (d): d is string => !!d && !isPersonalDomain(d)
      )
    ),
  ]
  const evidenced = contacts.filter((c) => c.evidenceUrl || c.verifiedAt)
  return {
    payload: {
      name: s.name,
      type: /forward|freight|logistic/i.test(s.kind ?? '') ? 'forwarder' : 'supplier',
      domains,
      country: s.country?.slice(0, 2).toUpperCase() ?? null,
      website: s.website,
      contacts: contacts
        .filter((c) => c.email || c.phone)
        .map((c) => ({
          name: c.name ?? '',
          ...(c.email ? { email: c.email.toLowerCase() } : {}),
          ...(c.phone ? { phone: c.phone } : {}),
          ...(c.role ? { role: c.role } : {}),
        })),
      seen: { first: s.createdAt, last: s.updatedAt },
      volume: { enquiries: 0, rfqs: 0, threads: 0 },
    },
    confidence: importConfidence({
      domainMatch: domains.length > 0,
      signatureEvidence: evidenced.length > 0,
      sourcesAgree: 2,
    }),
    evidence: evidenced.slice(0, 3).map((c) => c.evidenceUrl ?? 'verified contact'),
  }
}

export interface LegacyEnquiryRow {
  id: string
  code: string
  title: string
  bidNo: string | null
  sourceRef: string | null
  status: string | null
  accountId: string | null
  createdAt: string
}
export interface LegacyEnquiryLineRow {
  id: string
  enquiryId: string
  position: number
  description: string
  partNumber: string | null
  qty: string | null
  unit: string | null
}

export type ImportedStatus = 'won' | 'lost' | 'no_reply' | 'quoted' | 'no_thread' | 'open'

export interface EnquiryCandidatePayload {
  title: string
  clientRef: string | null
  date: string
  companyKey: string | null
  indusQ: string[]
  lines: Array<{
    position: number
    description: string
    partNumber?: string
    qty?: string
    uom?: string
  }>
  status: ImportedStatus
  poSeen: boolean
  threadId?: string | null
  /** The old admin's own enquiry code (ENQ-YYYY-NNNN), kept as the Ops ref when it is free. */
  code?: string
}

/** The old admin's enquiry statuses in Ops words. */
export function legacyEnquiryStatus(status: string | null): ImportedStatus {
  const s = (status ?? '').toLowerCase()
  if (/won|order|accepted|po/.test(s)) return 'won'
  if (/lost|declined|regret|cancel/.test(s)) return 'lost'
  if (/quot|sent/.test(s)) return 'quoted'
  if (/expired|no.?reply/.test(s)) return 'no_reply'
  return 'open'
}

export function mapLegacyEnquiry(
  e: LegacyEnquiryRow,
  lines: readonly LegacyEnquiryLineRow[],
  quoteCodes: readonly string[] = []
): { payload: EnquiryCandidatePayload; confidence: ImportConfidence } {
  const status = legacyEnquiryStatus(e.status)
  return {
    payload: {
      title: e.title,
      clientRef: e.bidNo ?? e.sourceRef ?? null,
      date: e.createdAt,
      companyKey: e.accountId ? legacyKey('accounts', e.accountId) : null,
      indusQ: quoteCodes.map((c) => parseIndusQ(c)?.canonical).filter((c): c is string => !!c),
      lines: [...lines]
        .sort((a, b) => a.position - b.position)
        .map((l) => ({
          position: l.position,
          description: l.description,
          ...(l.partNumber ? { partNumber: l.partNumber } : {}),
          ...(l.qty ? { qty: l.qty } : {}),
          ...(l.unit ? { uom: l.unit } : {}),
        })),
      status,
      poSeen: status === 'won',
      code: e.code,
    },
    confidence: importConfidence({
      sourcesAgree: 2,
      poOrInvoiceSeen: status === 'won',
      domainMatch: !!e.accountId,
    }),
  }
}

export interface LegacyQuoteRow {
  id: string
  code: string
  enquiryId: string | null
  rfqId: string | null
  revision: number
  total: string
  currency: string
  sentAt: string | null
  acceptedAt: string | null
  declinedAt: string | null
  expiresAt: string | null
  pdfMediaId: string | null
}
export interface LegacyQuoteLineRow {
  id: string
  quoteId: string
  position: number
  description: string
  qty: string
  unitPrice: string
}

export interface QuotationCandidatePayload {
  number: string
  revision: number
  date: string | null
  currency: string
  total: string
  status: 'sent' | 'won' | 'lost'
  enquiryKey: string | null
  lines: Array<{
    position: number
    description: string
    qty: string
    unitPrice: string
    partNumber?: string
  }>
  pdfMediaId?: string | null
  zohoEstimateId?: string | null
}

export function mapLegacyQuote(
  q: LegacyQuoteRow,
  lines: readonly LegacyQuoteLineRow[]
): { payload: QuotationCandidatePayload; confidence: ImportConfidence } | null {
  const n = parseIndusQ(q.code)
  if (!n) return null
  return {
    payload: {
      number: q.revision > 1 && !n.revision ? `${n.base}-R${q.revision}` : n.canonical,
      revision: Math.max(1, q.revision || n.revision || 1),
      date: q.sentAt,
      currency: q.currency,
      total: q.total,
      status: q.acceptedAt ? 'won' : q.declinedAt ? 'lost' : 'sent',
      enquiryKey: q.enquiryId
        ? legacyKey('enquiries', q.enquiryId)
        : q.rfqId
          ? legacyKey('rfqs', q.rfqId)
          : null,
      lines: [...lines]
        .sort((a, b) => a.position - b.position)
        .map((l) => ({
          position: l.position,
          description: l.description,
          qty: l.qty,
          unitPrice: l.unitPrice,
        })),
      pdfMediaId: q.pdfMediaId,
    },
    confidence: importConfidence({
      personRecorded: true,
      poOrInvoiceSeen: !!q.acceptedAt,
      domainMatch: !!(q.enquiryId || q.rfqId),
    }),
  }
}

export interface LegacyCallbackRow {
  id: string
  createdAt: string
  name: string
  email: string
  phoneE164: string
  category: string | null
  description: string | null
  status: string | null
}

export function mapLegacyCallback(c: LegacyCallbackRow) {
  return {
    payload: {
      name: c.name,
      email: c.email.toLowerCase(),
      phoneE164: c.phoneE164,
      category: c.category,
      description: c.description,
      receivedAt: c.createdAt,
      closed: true,
    },
    confidence: 'sure' as ImportConfidence,
  }
}

/**
 * One enquiry seen in several places is one candidate (board 119 "Mail · Old admin · Zoho"): keyed by the INDUS/Q
 * base number when there is one, else the client ref, else the thread. Lower-case, trimmed.
 */
export function enquiryMergeKey(k: {
  indusQ?: string | null
  clientRef?: string | null
  threadId?: string | null
}): string | null {
  const q = parseIndusQ(k.indusQ ?? '')
  if (q) return `q:${q.value}`
  const ref = k.clientRef?.trim().toLowerCase().replace(/\s+/g, ' ')
  if (ref) return `ref:${ref}`
  return k.threadId ? `thread:${k.threadId}` : null
}
