import 'server-only'
import { randomUUID } from 'node:crypto'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import type { AuditEntry } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'
import { requestAction } from '../assistant/request'
import type { SniffedKind } from '../intake/parse/index'
import { manualRefusal, verifyEnquiryUpload } from '../quotes/manual-upload'
import { OPS_BUCKETS } from '../storage/buckets'
import { getStorage } from '../storage/storage'
import { attachToItem } from './bid-pack'

/**
 * Tender documents and requirements (S32-T02, board 173). Tender documents and addenda are dropped on the
 * Requirements section (the Files tab is not built yet): the browser PUTs to `tender/<enquiry>/<uuid>.<ext>` in
 * ops-uploads, Ops reads the object back (size, magic bytes, sha256), records the stored file and a `document`
 * (tender_document or tender_addendum, received) and asks `tender_requirements` to read it. The same path takes
 * evidence for one requirement and a renewal notice for a company document (stored as its own document; the
 * company document's file is never touched).
 */
type Tx = Prisma.TransactionClient
type Actor = { id: string; role: 'owner' | 'helper' }

const ALLOWED: Record<string, SniffedKind[]> = {
  pdf: ['pdf'],
  xlsx: ['xlsx'],
  docx: ['docx'],
  png: ['image'],
  jpg: ['image'],
  jpeg: ['image'],
}
const extOf = (name: string) => /\.([a-z0-9]{1,5})$/i.exec(name.trim())?.[1]?.toLowerCase() ?? ''

export type TenderUploadPurpose =
  | { kind: 'tender_document' }
  | { kind: 'tender_addendum' }
  | { kind: 'evidence'; requirementId: string }
  | { kind: 'renewal'; complianceDocumentId: string }
  | { kind: 'bid_item'; itemId: string }
  | { kind: 'receipt' }

export async function createTenderDocSlot(
  enquiryId: string,
  file: { name: string; size: number }
): Promise<{ key: string; uploadUrl: string }> {
  const why = manualRefusal(file)
  if (why) throw new SafeError(why)
  if (!ALLOWED[extOf(file.name)])
    throw new SafeError('Use PDF, Excel, Word or a photo (PNG, JPEG).')
  const key = `tender/${enquiryId}/${randomUUID()}.${extOf(file.name)}`
  const { url } = await getStorage().createSignedUploadUrl(OPS_BUCKETS.uploads, key)
  return { key, uploadUrl: url }
}

export interface ConfirmedTenderUpload {
  documentId: string
  storedFileId: string
  audit: AuditEntry[]
  /** Set for tender documents and addenda: the requirement read is asked after the commit. */
  read: { documentId: string; sha256: string } | null
}

/** Verify (no transaction open), then record file, document and the purpose's effect in one transaction. */
export async function confirmTenderUpload(input: {
  enquiryId: string
  key: string
  filename: string
  purpose: TenderUploadPurpose
  actor: Actor
}): Promise<ConfirmedTenderUpload> {
  const v = await verifyEnquiryUpload('tender', input.enquiryId, input.key, input.filename, ALLOWED)
  const out = await opsDb.$transaction(async (tx) => {
    const t = await tx.tender.findUnique({
      where: { enquiryId: input.enquiryId },
      select: { id: true, tenderRef: true },
    })
    if (!t) throw new SafeError('This enquiry is not a tender.')
    const file = await tx.storedFile.create({
      data: {
        bucket: OPS_BUCKETS.uploads,
        path: input.key,
        filename: input.filename.slice(0, 200),
        mimeType: v.mime,
        sizeBytes: v.sizeBytes,
        sha256: v.sha256,
        source: 'upload',
        uploadedById: input.actor.id,
      },
      select: { id: true },
    })
    const kind: $Enums.DocumentKind =
      input.purpose.kind === 'tender_document' || input.purpose.kind === 'tender_addendum'
        ? input.purpose.kind
        : 'other'
    const doc = await tx.document.create({
      data: {
        kind,
        direction: 'received',
        status: 'received',
        enquiryId: input.enquiryId,
        subjectType: 'tender',
        subjectId: t.id,
        versions: {
          create: {
            version: 1,
            fileId: file.id,
            sha256: v.sha256,
            createdByKind: 'user',
            createdById: input.actor.id,
            note:
              input.purpose.kind === 'renewal'
                ? 'Renewal notice'
                : input.purpose.kind === 'evidence'
                  ? 'Evidence for a tender requirement'
                  : input.purpose.kind === 'bid_item'
                    ? 'Bid pack file'
                    : input.purpose.kind === 'receipt'
                      ? 'Submission receipt'
                      : null,
          },
        },
      },
      select: { id: true },
    })
    const audit: AuditEntry[] = [
      {
        subjectType: 'enquiry',
        subjectId: input.enquiryId,
        enquiryId: input.enquiryId,
        kind: 'documents',
        field: 'tender.document',
        after: {
          documentId: doc.id,
          kind: input.purpose.kind,
          filename: input.filename.slice(0, 200),
        },
      },
    ]
    if (input.purpose.kind === 'evidence')
      audit.push(
        ...(await attachEvidence(tx, input.purpose.requirementId, { documentId: doc.id }, t.id))
      )
    if (input.purpose.kind === 'bid_item')
      audit.push(...(await attachToItem(tx, input.purpose.itemId, doc.id)))
    if (input.purpose.kind === 'renewal')
      audit.push(
        ...(await attachRenewalNotice(
          tx,
          input.purpose.complianceDocumentId,
          doc.id,
          t.id,
          input.enquiryId
        ))
      )
    return { documentId: doc.id, storedFileId: file.id, audit }
  })
  return {
    ...out,
    read:
      input.purpose.kind === 'tender_document' || input.purpose.kind === 'tender_addendum'
        ? { documentId: out.documentId, sha256: v.sha256 }
        : null,
  }
}

/** Ask the Assistant to read a tender document (after the commit; the runner waits while paused). */
export async function requestRequirementRead(
  enquiryId: string,
  documentId: string,
  sha256: string
) {
  await requestAction({
    actionKey: 'tender_requirements',
    subjectType: 'document',
    subjectId: documentId,
    enquiryId,
    trigger: 'tender.document.added',
    origin: 'live',
    sourceVersion: sha256.slice(0, 16),
  })
}

async function requirementOf(tx: Tx, id: string, tenderId?: string) {
  const r = await tx.tenderRequirement.findUnique({
    where: { id },
    select: {
      id: true,
      tenderId: true,
      status: true,
      text: true,
      note: true,
      tender: { select: { enquiryId: true } },
    },
  })
  if (!r || (tenderId && r.tenderId !== tenderId))
    throw new SafeError('That requirement is not here.')
  return r
}

/** Ready, missing, in progress or not applicable (N/A needs a note: the reason stays on the row). */
export async function setRequirementStatus(
  tx: Tx,
  id: string,
  next: { status: $Enums.RequirementStatus; note?: string | null },
  actor: Actor
): Promise<AuditEntry[]> {
  const r = await requirementOf(tx, id)
  const note = next.note?.trim() || null
  if (next.status === 'not_applicable' && (!note || note.length < 3))
    throw new SafeError('Say why it does not apply.')
  await tx.tenderRequirement.update({
    where: { id },
    data: {
      status: next.status,
      ...(note ? { note } : {}),
      decidedById: actor.id,
      decidedAt: new Date(),
    },
  })
  return [
    {
      subjectType: 'enquiry',
      subjectId: r.tender.enquiryId,
      enquiryId: r.tender.enquiryId,
      kind: 'status',
      field: 'tender.requirement.status',
      before: r.status,
      after: next.status,
      note: `${r.text.slice(0, 80)}${note ? ` · ${note}` : ''}`,
    },
  ]
}

/** A company document from the store, or an uploaded document, as the evidence for one requirement. */
export async function attachEvidence(
  tx: Tx,
  requirementId: string,
  evidence: { complianceDocumentId: string } | { documentId: string },
  tenderId?: string
): Promise<AuditEntry[]> {
  const r = await requirementOf(tx, requirementId, tenderId)
  if ('complianceDocumentId' in evidence) {
    const c = await tx.complianceDocument.findUnique({
      where: { id: evidence.complianceDocumentId },
      select: { id: true, companyId: true, archivedAt: true },
    })
    if (!c || c.companyId !== null || c.archivedAt)
      throw new SafeError('That company document is not in the store.')
  }
  await tx.tenderRequirement.update({
    where: { id: requirementId },
    data: {
      status: 'ready',
      ...('complianceDocumentId' in evidence
        ? { complianceDocumentId: evidence.complianceDocumentId }
        : { evidenceDocumentId: evidence.documentId }),
    },
  })
  return [
    {
      subjectType: 'enquiry',
      subjectId: r.tender.enquiryId,
      enquiryId: r.tender.enquiryId,
      kind: 'documents',
      field: 'tender.requirement.evidence',
      before: r.status,
      after: 'ready',
      note: r.text.slice(0, 80),
    },
  ]
}

/**
 * A renewal notice for a company document that lapses during the bid validity: stored as its own document (the
 * company document and its file stay as they were); every requirement of this tender that leans on that company
 * document becomes ready with the note "Renewal notice attached".
 */
export async function attachRenewalNotice(
  tx: Tx,
  complianceDocumentId: string,
  documentId: string,
  tenderId: string,
  enquiryId: string
): Promise<AuditEntry[]> {
  const c = await tx.complianceDocument.findUnique({
    where: { id: complianceDocumentId },
    select: { id: true, title: true, companyId: true, note: true },
  })
  if (!c || c.companyId !== null) throw new SafeError('That company document is not in the store.')
  const { count } = await tx.tenderRequirement.updateMany({
    where: { tenderId, complianceDocumentId },
    data: { status: 'ready', evidenceDocumentId: documentId, note: 'Renewal notice attached' },
  })
  return [
    {
      subjectType: 'enquiry',
      subjectId: enquiryId,
      enquiryId,
      kind: 'documents',
      field: 'tender.renewal_notice',
      after: { complianceDocumentId, documentId, requirements: count },
      note: `Renewal notice attached for ${c.title}`,
    },
  ]
}
