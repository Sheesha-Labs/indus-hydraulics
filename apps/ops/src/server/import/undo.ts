import 'server-only'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'

/**
 * Undo an import (S20-T02a, ADR-11, board 121 "Undo import…"). Removes, in dependency order and at most 500 rows a
 * step, every record the job created that nobody has touched since; marks those imported_record rows undone; keeps
 * touched records and lists them with the reason. A record another record now uses (a foreign key refuses the
 * delete) is kept and marked touched ("in use"). The mail mirror stays: only the links the import made go with
 * their enquiry. Gmail and Zoho are never called.
 */
export const UNDO_BATCH = 500

/** Children before parents. */
export const UNDO_ORDER: readonly $Enums.RecordType[] = [
  'supplier_quote_line',
  'supplier_quote',
  'quotation',
  'enquiry_line',
  'enquiry',
  'callback_request',
  'part',
  'contact',
  'company',
]

type Db = Prisma.TransactionClient

async function deleteRecord(tx: Db, type: $Enums.RecordType, id: string): Promise<boolean> {
  switch (type) {
    case 'supplier_quote_line':
      return (await tx.supplierQuoteLine.deleteMany({ where: { id } })).count > 0
    case 'supplier_quote':
      await tx.supplierQuoteLine.deleteMany({ where: { quoteId: id } })
      return (await tx.supplierQuote.deleteMany({ where: { id } })).count > 0
    case 'quotation': {
      const r = await tx.$queryRaw<
        Array<{ ok: boolean }>
      >`SELECT ops.import_undo_quotation(${id}::uuid) AS ok`
      return r[0]?.ok === true
    }
    case 'enquiry_line':
      return (await tx.enquiryLine.deleteMany({ where: { id } })).count > 0
    case 'enquiry':
      await tx.mailLink.deleteMany({ where: { enquiryId: id } })
      await tx.mailThread.updateMany({ where: { enquiryId: id }, data: { enquiryId: null } })
      await tx.enquiryLine.deleteMany({ where: { enquiryId: id } })
      return (await tx.enquiry.deleteMany({ where: { id } })).count > 0
    case 'callback_request':
      return (await tx.callbackRequest.deleteMany({ where: { id } })).count > 0
    case 'part':
      await tx.partAlias.deleteMany({ where: { partId: id } })
      await tx.partEquivalence.deleteMany({ where: { OR: [{ partAId: id }, { partBId: id }] } })
      return (await tx.part.deleteMany({ where: { id } })).count > 0
    case 'contact':
      return (await tx.contact.deleteMany({ where: { id } })).count > 0
    case 'company':
      await tx.clientProfile.deleteMany({ where: { companyId: id } })
      await tx.supplierProfile.deleteMany({ where: { companyId: id } })
      return (await tx.company.deleteMany({ where: { id } })).count > 0
    default:
      return false
  }
}

const inUse = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError
    ? e.code === 'P2003' || e.code === 'P2014'
    : /foreign key/i.test(String((e as Error)?.message ?? ''))

/**
 * One undo step: up to 500 untouched, not-undone records of one type. Each record is its own short transaction so
 * one record in use does not keep the rest. Returns what was removed and kept, and whether this type has more.
 */
export async function undoStep(
  jobId: string,
  type: $Enums.RecordType
): Promise<{ removed: number; kept: number; more: boolean }> {
  const rows = await opsDb.importedRecord.findMany({
    where: { jobId, recordType: type, touchedAt: null, undoneAt: null },
    orderBy: { id: 'asc' },
    take: UNDO_BATCH,
    select: { id: true, recordId: true },
  })
  let removed = 0
  let kept = 0
  for (const r of rows) {
    try {
      const gone = await opsDb.$transaction((tx) => deleteRecord(tx, type, r.recordId))
      await opsDb.importedRecord.update({
        where: { id: r.id },
        data: gone
          ? { undoneAt: new Date() }
          : { touchedAt: new Date(), touchedReason: 'no longer removable' },
      })
      if (gone) removed += 1
      else kept += 1
    } catch (e) {
      if (!inUse(e)) throw e
      await opsDb.importedRecord.update({
        where: { id: r.id },
        data: { touchedAt: new Date(), touchedReason: 'in use by another record' },
      })
      kept += 1
    }
  }
  return { removed, kept, more: rows.length === UNDO_BATCH }
}

/** After the last step: the job is undone, and the list of records kept, with why. */
export async function finishUndo(jobId: string): Promise<{
  removed: number
  kept: Array<{ recordType: string; recordId: string; reason: string }>
}> {
  await opsDb.importJob.update({
    where: { id: jobId },
    data: { status: 'undone', undoneAt: new Date() },
  })
  const [removed, kept] = await Promise.all([
    opsDb.importedRecord.count({ where: { jobId, undoneAt: { not: null } } }),
    opsDb.importedRecord.findMany({
      where: { jobId, undoneAt: null },
      orderBy: { recordType: 'asc' },
      take: 500,
      select: { recordType: true, recordId: true, touchedReason: true },
    }),
  ])
  return {
    removed,
    kept: kept.map((k) => ({
      recordType: k.recordType,
      recordId: k.recordId,
      reason: k.touchedReason ?? 'changed since',
    })),
  }
}

/** What undo would do, for the consequence sentence in the dialog. */
export async function undoPreview(jobId: string): Promise<{ removable: number; kept: number }> {
  const [removable, kept] = await Promise.all([
    opsDb.importedRecord.count({ where: { jobId, touchedAt: null, undoneAt: null } }),
    opsDb.importedRecord.count({ where: { jobId, touchedAt: { not: null }, undoneAt: null } }),
  ])
  return { removable, kept }
}
