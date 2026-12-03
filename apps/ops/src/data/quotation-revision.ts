import 'server-only'
import type { RevisionMeta } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { quotationDocument, type QuotationDoc } from '../server/quotation/document'
import { revisionMetaFor } from '../server/quotation/revise'

/**
 * Board 159 (S23-T02): one revision of the enquiry's quotation, R1 being the first (kind standard, no suffix): its
 * document, its reason and note, the "Changes from" switch and the computed changes against the one it supersedes.
 */
export interface RevisionPage {
  enquiryRef: string
  quotationId: string
  label: string
  number: string | null
  status: string
  kind: string
  reason: string | null
  note: string | null
  printChangesNote: boolean
  version: number
  meta: RevisionMeta | null
  doc: QuotationDoc
  /** The other revisions of this base, for the switcher. */
  siblings: Array<{ label: string; status: string }>
}

export async function getRevisionPage(enquiryRef: string, rev: string): Promise<RevisionPage | null> {
  const n = Number(rev.slice(1))
  const all = await opsDb.quotation.findMany({
    where: { enquiry: { ref: enquiryRef }, kind: { in: ['standard', 'revision'] }, status: { not: 'cancelled' } },
    orderBy: [{ revision: 'asc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      number: true,
      status: true,
      kind: true,
      revision: true,
      revisionReason: true,
      revisionNote: true,
      printChangesNote: true,
      version: true,
    },
  })
  const q = all.find((x) => x.revision === n)
  if (!q) return null
  const [meta, doc] = await Promise.all([revisionMetaFor(q.id), quotationDocument(q.id)])
  return {
    enquiryRef,
    quotationId: q.id,
    label: `R${q.revision}`,
    number: q.number,
    status: q.status,
    kind: q.kind,
    reason: q.revisionReason,
    note: q.revisionNote,
    printChangesNote: q.printChangesNote,
    version: q.version,
    meta,
    doc,
    siblings: [...new Map(all.map((x) => [x.revision, { label: `R${x.revision}`, status: x.status }])).values()],
  }
}
