import 'server-only'
import { awardFromPo } from '../../tenders/addenda'
import type { VerifiedPo } from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'
import { writeTracked } from '../../assistant/write-tracked'

/**
 * Open a PO check (S22-T03; board 69): the PO a client sent, read and matched to a quotation, waiting for a person
 * to decide each difference (S22-T04) before the order is created. Inside the caller's transaction: the po_check
 * row, the PO filed as a received client_po document (with the stored attachment), the email linked to the enquiry
 * (never a new enquiry, no ENQ number), one activity row. Idempotent on the message: a second run returns the check
 * it already opened.
 */
export async function createPoCheck(
  tx: Prisma.TransactionClient,
  i: {
    enquiryId: string
    quotationId: string
    messageId: string | null
    po: VerifiedPo
    flags: string[]
    file: { fileId: string } | null
    actionId: string | null
    companyId: string | null
  }
): Promise<{ id: string; created: boolean }> {
  if (i.messageId) {
    const existing = await tx.poCheck.findFirst({
      where: { mailMessageId: i.messageId },
      select: { id: true },
    })
    if (existing) return { id: existing.id, created: false }
  }
  // A PO number is unique per kind on documents: a number already filed stays in the extracted fields only.
  const taken = i.po.poNumber
    ? await tx.document.findFirst({
        where: { kind: 'client_po', number: i.po.poNumber, revision: 1 },
        select: { id: true },
      })
    : null
  let checkId = ''
  await writeTracked(
    tx,
    {
      actor: { kind: 'assistant' },
      actionId: i.actionId,
      enquiryId: i.enquiryId,
      subjectType: 'enquiry',
      subjectId: i.enquiryId,
      changes: [
        { field: 'clientPo', before: null, after: i.po.poNumber ?? 'received', kind: 'documents' },
      ],
      note: `Client PO ${i.po.poNumber ?? ''} received and matched; the PO check is open`.replace(
        /\s+/g,
        ' '
      ),
    },
    async (t) => {
      const doc = await t.document.create({
        data: {
          kind: 'client_po',
          direction: 'received',
          status: 'received',
          number: taken ? null : i.po.poNumber,
          enquiryId: i.enquiryId,
          companyId: i.companyId,
          subjectType: 'quotation',
          subjectId: i.quotationId,
          currentVersion: 1,
          extractedFields: {
            source: 'email',
            poNumber: i.po.poNumber,
            poDate: i.po.poDate,
          } as Prisma.InputJsonValue,
          versions: {
            create: { version: 1, fileId: i.file?.fileId ?? null, createdByKind: 'system' },
          },
        },
        select: { id: true },
      })
      const check = await t.poCheck.create({
        data: {
          enquiryId: i.enquiryId,
          quotationId: i.quotationId,
          clientPoDocumentId: doc.id,
          mailMessageId: i.messageId,
          clientPoNumber: i.po.poNumber,
          clientPoDate: i.po.poDate ? new Date(`${i.po.poDate}T00:00:00Z`) : null,
          flags: i.flags,
          extracted: i.po as unknown as Prisma.InputJsonValue,
          actionId: i.actionId,
        },
        select: { id: true },
      })
      checkId = check.id
      // S32-T06: a PO on a tender still being evaluated means the tender was awarded.
      await awardFromPo(t, i.enquiryId, i.po.poNumber ?? null)
      if (i.messageId)
        await t.mailLink.upsert({
          where: {
            messageId_subjectType_subjectId: {
              messageId: i.messageId,
              subjectType: 'enquiry',
              subjectId: i.enquiryId,
            },
          },
          create: {
            messageId: i.messageId,
            enquiryId: i.enquiryId,
            subjectType: 'enquiry',
            subjectId: i.enquiryId,
            linkedBy: 'assistant',
            confidence: 'sure',
            actionId: i.actionId,
          },
          update: { removedAt: null },
        })
    }
  )
  return { id: checkId, created: true }
}
