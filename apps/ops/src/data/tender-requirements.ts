import 'server-only'
import {
  bidValidUntilOf,
  encodeEvidenceId,
  localDateKey,
  shortDocName,
  sourceLabel,
  summaryLine,
  validityAgainstTender,
  type DocValidity,
  type EvidenceKind,
  type RequirementCategoryValue,
  type RequirementStatusValue,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { cache } from 'react'

/**
 * Board 173's read (S32-T02): the tender's requirements with their source (short document name, page, the span
 * the Why? drawer opens), the tender documents, Indus's company documents judged against closing and the bid
 * validity, and how many of the Assistant's questions about the documents wait in Review.
 */
export interface RequirementRow {
  id: string
  category: RequirementCategoryValue
  text: string
  status: RequirementStatusValue
  evidenceKind: EvidenceKind | null
  onFile: boolean
  note: string | null
  confidence: string | null
  source: { label: string; href: string | null } | null
}

export interface CompanyDocRow {
  id: string
  title: string
  sub: string
  validity: DocValidity
  sentence: string
  fileId: string | null
}

export interface TenderRequirementsView {
  tenderId: string
  enquiryRef: string
  status: string
  summary: string
  rows: RequirementRow[]
  documents: Array<{ id: string; name: string; filename: string; kind: string; addedAt: Date }>
  companyDocs: CompanyDocRow[]
  questionsWaiting: number
  reading: number
  closingDate: string
  bidValidityDays: number | null
}

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

async function load(ref: string): Promise<TenderRequirementsView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      tender: {
        select: {
          id: true,
          status: true,
          closingAt: true,
          buyerTimezone: true,
          bidValidUntil: true,
          bidValidityDays: true,
          requirements: {
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              category: true,
              text: true,
              status: true,
              evidenceKind: true,
              complianceDocumentId: true,
              evidenceDocumentId: true,
              note: true,
              confidence: true,
              sourceDocumentId: true,
              sourcePage: true,
              sourceSpanId: true,
            },
          },
        },
      },
    },
  })
  if (!e?.tender) return null
  const t = e.tender
  const [docs, company, waiting] = await Promise.all([
    opsDb.document.findMany({
      where: { enquiryId: e.id, kind: { in: ['tender_document', 'tender_addendum'] } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        kind: true,
        createdAt: true,
        versions: { orderBy: { version: 'desc' }, take: 1, select: { file: { select: { filename: true } } } },
      },
    }),
    opsDb.complianceDocument.findMany({
      where: { companyId: null, archivedAt: null },
      orderBy: [{ kind: 'asc' }, { expiresAt: 'desc' }],
      select: { id: true, title: true, number: true, issuer: true, expiresAt: true, fileId: true, kind: true },
    }),
    opsDb.assistantAction.groupBy({
      by: ['state'],
      where: { enquiryId: e.id, actionKey: 'tender_requirements', state: { in: ['proposed', 'later', 'queued', 'running'] } },
      _count: { _all: true },
    }),
  ])
  const firstMain = docs.find((d) => d.kind === 'tender_document')?.id
  const names = new Map(
    docs.map((d) => [d.id, shortDocName(d.versions[0]?.file?.filename ?? 'Document', d.id === firstMain)])
  )
  const closingDate = localDateKey(t.closingAt, t.buyerTimezone)
  const validUntil = bidValidUntilOf(closingDate, t.bidValidUntil?.toISOString().slice(0, 10) ?? null, t.bidValidityDays)
  const rows: RequirementRow[] = t.requirements.map((r) => ({
    id: r.id,
    category: r.category,
    text: r.text,
    status: r.status,
    evidenceKind: (r.evidenceKind as EvidenceKind | null) ?? null,
    onFile: !!(r.complianceDocumentId || r.evidenceDocumentId),
    note: r.note,
    confidence: r.confidence,
    source: r.sourceDocumentId
      ? {
          label: sourceLabel(names.get(r.sourceDocumentId) ?? 'Document', r.sourcePage),
          href: r.sourceSpanId ? `/why/${encodeEvidenceId({ kind: 'span', spanId: r.sourceSpanId })}` : null,
        }
      : null,
  }))
  const count = (states: string[]) =>
    waiting.filter((w) => states.includes(w.state)).reduce((n, w) => n + w._count._all, 0)
  return {
    tenderId: t.id,
    enquiryRef: e.ref,
    status: t.status,
    summary: summaryLine(rows),
    rows,
    documents: docs.map((d) => ({
      id: d.id,
      name: names.get(d.id) ?? 'Document',
      filename: d.versions[0]?.file?.filename ?? '',
      kind: d.kind,
      addedAt: d.createdAt,
    })),
    companyDocs: company.map((c) => {
      const expires = c.expiresAt?.toISOString().slice(0, 10) ?? null
      const v = validityAgainstTender({
        expiresAt: expires,
        closingDate,
        bidValidUntil: validUntil,
        bidValidityDays: t.bidValidityDays,
      })
      const after =
        v.status === 'lapses_during_validity' && v.daysAfterClosing !== null
          ? ` · ${v.daysAfterClosing} day${v.daysAfterClosing === 1 ? '' : 's'} after closing`
          : v.status === 'expired_at_closing'
            ? ' · before closing'
            : ''
      return {
        id: c.id,
        title: c.title,
        sub: c.expiresAt ? `Expires ${DAY.format(c.expiresAt)}${after}` : (c.number ?? c.issuer ?? 'No expiry'),
        validity: v.status,
        sentence: `${c.title} is ${v.sentence}`,
        fileId: c.fileId,
      }
    }),
    questionsWaiting: count(['proposed', 'later']),
    reading: count(['queued', 'running']),
    closingDate,
    bidValidityDays: t.bidValidityDays,
  }
}

export const getTenderRequirements = cache((ref: string) => load(ref))
