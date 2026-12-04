import 'server-only'
import { deriveItems, type BidItemStatus } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { cache } from 'react'
import { packInputs } from '../server/tenders/bid-pack'

/** Board 176's read (S32-T05): the pack items (stored, or derived before the first build), the last build, the submission. */
export interface BidItemRow {
  id: string | null
  kind: string
  label: string
  detail: string
  status: BidItemStatus
  missingCount: number
  stale: boolean
  files: number
}

export interface TenderBidView {
  enquiryRef: string
  tenderId: string
  tenderRef: string
  status: string
  version: number
  submissionMethod: 'portal' | 'email' | 'hand_delivery'
  submittedAt: Date | null
  submittedVia: string | null
  submittedBy: string | null
  receiptRef: string | null
  receiptFileId: string | null
  awardExpectedAt: Date | null
  items: BidItemRow[]
  build: {
    version: number
    status: string
    error: string | null
    pdfFileId: string | null
    zipFileId: string | null
    missing: Array<{ label: string; reason: string }>
  } | null
  building: boolean
}

async function load(ref: string): Promise<TenderBidView | null> {
  const t = await opsDb.tender.findFirst({
    where: { enquiry: { ref } },
    select: {
      id: true,
      tenderRef: true,
      status: true,
      version: true,
      submissionMethod: true,
      submittedAt: true,
      submittedVia: true,
      submittedById: true,
      submissionReceiptRef: true,
      receiptFileId: true,
      awardExpectedAt: true,
      bidPackItems: { orderBy: { position: 'asc' } },
    },
  })
  if (!t) return null
  const [builds, by] = await Promise.all([
    opsDb.bidPackBuild.findMany({ where: { tenderId: t.id }, orderBy: { version: 'desc' }, take: 2 }),
    t.submittedById ? opsDb.user.findUnique({ where: { id: t.submittedById }, select: { name: true } }) : null,
  ])
  let items: BidItemRow[]
  if (t.bidPackItems.length)
    items = t.bidPackItems.map((it) => ({
      id: it.id,
      kind: it.kind,
      label: it.label,
      detail: it.note ?? '',
      status: it.status,
      missingCount: it.status === 'missing' ? 1 : 0,
      stale: it.stale,
      files: it.documentIds.length + it.fileIds.length,
    }))
  else {
    const i = await packInputs(opsDb, t.id)
    items = deriveItems({
      requirements: i.requirements,
      deviations: i.deviations,
      pricing: i.pricing,
      scheduleName: i.schedule?.filename ?? null,
      bidBondRequired: i.bidBondRequired,
    }).map((d) => ({ id: null, kind: d.kind, label: d.label, detail: d.detail, status: d.status, missingCount: d.missingCount, stale: false, files: 0 }))
  }
  const last = builds.find((b) => b.status === 'done' || b.status === 'failed') ?? null
  return {
    enquiryRef: ref,
    tenderId: t.id,
    tenderRef: t.tenderRef,
    status: t.status,
    version: t.version,
    submissionMethod: t.submissionMethod,
    submittedAt: t.submittedAt,
    submittedVia: t.submittedVia,
    submittedBy: by?.name ?? null,
    receiptRef: t.submissionReceiptRef,
    receiptFileId: t.receiptFileId,
    awardExpectedAt: t.awardExpectedAt,
    items,
    build: last
      ? {
          version: last.version,
          status: last.status,
          error: last.error,
          pdfFileId: last.pdfFileId,
          zipFileId: last.zipFileId,
          missing: (last.missingItems as Array<{ label: string; reason: string }> | null) ?? [],
        }
      : null,
    building: builds.some((b) => b.status === 'running' || b.status === 'queued'),
  }
}

export const getTenderBid = cache((ref: string) => load(ref))
