import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { resolveByKey } from '../notify/resolve'
import { notifyKey } from '../notify/resolvers'

/**
 * The facts behind a "PO arrives" or "Client reply" card (S18-T03, board 229 console side). Read once when the card
 * is built; the card is deterministic (no model). The effect marks the submission processed.
 */
export interface PortalCardFacts {
  mode: 'accept' | 'changes'
  submissionId: string
  quotationId: string
  quotationNumber: string | null
  quotationTotal: string | null
  currency: string | null
  client: string
  enquiryRef: string | null
  name: string | null
  role: string | null
  email: string | null
  poNumber: string | null
  poToFollow: boolean
  poFile: { name: string; mime: string } | null
  lines: number[]
  message: string | null
  files: string[]
  at: string
  status: string
}

export async function portalCardFacts(
  submissionId: string,
  quotationId: string
): Promise<PortalCardFacts> {
  const [s, q] = await Promise.all([
    opsDb.clientPortalSubmission.findUniqueOrThrow({
      where: { id: submissionId },
      select: {
        kind: true,
        status: true,
        name: true,
        contactRole: true,
        email: true,
        poNumber: true,
        poToFollow: true,
        poFileId: true,
        lineNumbers: true,
        message: true,
        fileIds: true,
        createdAt: true,
      },
    }),
    opsDb.quotation.findUniqueOrThrow({
      where: { id: quotationId },
      select: {
        number: true,
        currency: true,
        total: true,
        client: { select: { name: true } },
        enquiry: { select: { ref: true } },
      },
    }),
  ])
  const fileRows = await opsDb.storedFile.findMany({
    where: { id: { in: [...(s.poFileId ? [s.poFileId] : []), ...s.fileIds] } },
    select: { id: true, filename: true, mimeType: true },
  })
  const po = s.poFileId ? fileRows.find((f) => f.id === s.poFileId) : null
  return {
    mode: s.kind === 'accept' ? 'accept' : 'changes',
    submissionId,
    quotationId,
    quotationNumber: q.number,
    quotationTotal: q.total ? q.total.toDecimalPlaces(2).toFixed(2) : null,
    currency: q.currency,
    client: q.client?.name ?? 'The client',
    enquiryRef: q.enquiry?.ref ?? null,
    name: s.name,
    role: s.contactRole,
    email: s.email,
    poNumber: s.poNumber,
    poToFollow: s.poToFollow,
    poFile: po ? { name: po.filename, mime: po.mimeType } : null,
    lines: s.lineNumbers,
    message: s.message,
    files: fileRows
      .filter((f) => s.fileIds.includes(f.id) && f.id !== s.poFileId)
      .map((f) => f.filename),
    at: s.createdAt.toISOString(),
    status: s.status,
  }
}

export async function markSubmissionProcessed(
  tx: Prisma.TransactionClient,
  submissionId: string,
  at: Date
): Promise<void> {
  await tx.clientPortalSubmission.updateMany({
    where: { id: submissionId, status: 'received' },
    data: { status: 'processed', processedAt: at },
  })
  await resolveByKey(notifyKey('fresh_link_requested', submissionId), undefined, tx, at)
  await resolveByKey(notifyKey('payment_advice_uploaded', submissionId), undefined, tx, at)
}
