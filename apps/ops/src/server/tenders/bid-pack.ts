import 'server-only'
import { deriveItems, type BidReq, type DerivedItem } from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import type { AuditEntry } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'

/**
 * The bid pack's items on the database (S32-T05, board 176). Items are derived from the tender's requirements,
 * deviations, pricing and bid bond (ops-core deriveItems) and kept as bid_pack_item rows: a person's N/A and the
 * files attached to an item survive a refresh; an item whose detail changed after the last build is stale until
 * the pack is built again.
 */
type Tx = Prisma.TransactionClient
type Db = Tx | typeof opsDb

export const BID_PACK_BUILD_REQUESTED = 'ops/tender.bidpack.build.requested' as const

const PRICED: readonly $Enums.QuotationStatus[] = [
  'approved',
  'sent',
  'viewed',
  'evaluating',
  'won',
]

export interface PackInputs {
  tenderId: string
  enquiryId: string
  tenderRef: string
  requirements: BidReq[]
  deviations: number
  pricing: { state: 'approved' | 'draft' | 'none'; lines: number; quotationId: string | null }
  schedule: { documentId: string; fileId: string; filename: string } | null
  bidBondRequired: boolean
}

export async function packInputs(db: Db, tenderId: string): Promise<PackInputs> {
  const t = await db.tender.findUniqueOrThrow({
    where: { id: tenderId },
    select: {
      id: true,
      enquiryId: true,
      tenderRef: true,
      bidBondRequired: true,
      requirements: {
        orderBy: { position: 'asc' },
        select: { id: true, category: true, text: true, status: true, evidenceKind: true },
      },
    },
  })
  const [deviations, quotations, docs] = await Promise.all([
    db.deviation.count({ where: { enquiryLine: { enquiryId: t.enquiryId }, status: 'accepted' } }),
    db.quotation.findMany({
      where: { enquiryId: t.enquiryId, status: { notIn: ['superseded', 'cancelled'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, _count: { select: { lines: true } } },
    }),
    db.document.findMany({
      where: { enquiryId: t.enquiryId, kind: { in: ['tender_document', 'tender_addendum'] } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
          select: { file: { select: { id: true, filename: true, mimeType: true } } },
        },
      },
    }),
  ])
  const approved = quotations.find((q) => PRICED.includes(q.status))
  const draft = quotations[0]
  const sheet = docs
    .map((d) => ({ documentId: d.id, file: d.versions[0]?.file }))
    .find((d) => d.file && /\.xlsx$/i.test(d.file.filename))
  return {
    tenderId: t.id,
    enquiryId: t.enquiryId,
    tenderRef: t.tenderRef,
    requirements: t.requirements.map((r) => ({ ...r, evidenceKind: r.evidenceKind })),
    deviations,
    pricing: approved
      ? { state: 'approved', lines: approved._count.lines, quotationId: approved.id }
      : draft
        ? { state: 'draft', lines: draft._count.lines, quotationId: draft.id }
        : { state: 'none', lines: 0, quotationId: null },
    schedule: sheet
      ? { documentId: sheet.documentId, fileId: sheet.file!.id, filename: sheet.file!.filename }
      : null,
    bidBondRequired: t.bidBondRequired,
  }
}

/** Upsert the derived items; keep a person's N/A and attached files; mark stale what changed since the last build. */
export async function refreshItems(tx: Tx, tenderId: string): Promise<DerivedItem[]> {
  const i = await packInputs(tx, tenderId)
  const derived = deriveItems({
    requirements: i.requirements,
    deviations: i.deviations,
    pricing: i.pricing,
    scheduleName: i.schedule?.filename ?? null,
    bidBondRequired: i.bidBondRequired,
  })
  const [existing, lastBuild] = await Promise.all([
    tx.bidPackItem.findMany({ where: { tenderId } }),
    tx.bidPackBuild.findFirst({
      where: { tenderId, status: 'done' },
      orderBy: { version: 'desc' },
      select: { finishedAt: true },
    }),
  ])
  const keep = new Set<string>()
  for (const d of derived) {
    const was = existing.find((e) => e.kind === d.kind && e.label === d.label)
    const attached = (was?.fileIds.length ?? 0) + (was?.documentIds.length ?? 0) > 0
    const personNa = was?.status === 'not_applicable' && !!was.note && was.note !== d.detail
    const status: $Enums.RequirementStatus = personNa
      ? 'not_applicable'
      : attached && d.status !== 'not_applicable'
        ? 'ready'
        : d.status
    const stale = !!lastBuild && !!was && was.note !== d.detail && !personNa
    const data = {
      status,
      position: d.position,
      requirementId: d.requirementIds[0] ?? null,
      note: personNa ? was!.note : d.detail,
      stale: stale || (was?.stale ?? false),
      required: true,
    }
    if (was) {
      await tx.bidPackItem.update({ where: { id: was.id }, data })
      keep.add(was.id)
    } else {
      const row = await tx.bidPackItem.create({
        data: { tenderId, kind: d.kind, label: d.label, documentIds: [], ...data, stale: false },
        select: { id: true },
      })
      keep.add(row.id)
    }
  }
  await tx.bidPackItem.deleteMany({
    where: {
      tenderId,
      id: { notIn: [...keep] },
      fileIds: { isEmpty: true },
      documentIds: { isEmpty: true },
    },
  })
  return derived
}

async function itemOf(tx: Tx, id: string) {
  const it = await tx.bidPackItem.findUnique({
    where: { id },
    select: {
      id: true,
      label: true,
      status: true,
      tenderId: true,
      tender: { select: { enquiryId: true, status: true } },
    },
  })
  if (!it) throw new SafeError('That pack item is not here.')
  if (it.tender.status !== 'preparing')
    throw new SafeError('The pack of a submitted tender stays as it was.')
  return it
}

export async function markItemNotApplicable(
  tx: Tx,
  id: string,
  note: string
): Promise<AuditEntry[]> {
  const it = await itemOf(tx, id)
  const n = note.trim()
  if (n.length < 3) throw new SafeError('Say why it is not needed.')
  await tx.bidPackItem.update({ where: { id }, data: { status: 'not_applicable', note: n } })
  return [
    {
      subjectType: 'enquiry',
      subjectId: it.tender.enquiryId,
      enquiryId: it.tender.enquiryId,
      kind: 'documents',
      field: 'tender.bid_pack.item',
      before: it.status,
      after: 'not_applicable',
      note: `${it.label}: ${n}`,
    },
  ]
}

/** An uploaded document (signed, sniffed) attached to one item: the item is ready. */
export async function attachToItem(tx: Tx, id: string, documentId: string): Promise<AuditEntry[]> {
  const it = await itemOf(tx, id)
  const row = await tx.bidPackItem.findUniqueOrThrow({
    where: { id },
    select: { documentIds: true },
  })
  await tx.bidPackItem.update({
    where: { id },
    data: {
      documentIds: [...new Set([...row.documentIds, documentId])],
      status: 'ready',
      stale: true,
    },
  })
  return [
    {
      subjectType: 'enquiry',
      subjectId: it.tender.enquiryId,
      enquiryId: it.tender.enquiryId,
      kind: 'documents',
      field: 'tender.bid_pack.item',
      before: it.status,
      after: 'ready',
      note: `${it.label}: file attached`,
    },
  ]
}
