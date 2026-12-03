import 'server-only'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { registerGateCheck, type GateHookInput } from '../mail-send/hooks'
import type { ImportSource, MaterialisedRecord, Tx } from './types'

/**
 * Provenance of imported records (S20-T02a, ADR-09, ADR-10, ADR-11). One imported_record row per live record an
 * import created. `touchedAt` is set the first time a person or a non-import action changes the record (the
 * writeTracked hook) or undo finds another record using it; undo keeps touched records.
 *
 * The external-effect rule (fixed, code not a setting): an action that emails anyone or writes to Zoho is never
 * proposed or sent for a record the import created that nobody has changed since. It is enforced twice:
 * resolveLevel blocks it (assistant/runner.ts passes `subjectImported`), and the send gate refuses it
 * (`imported_record` gate check registered with the send function).
 */
export async function recordImported(
  tx: Tx,
  jobId: string,
  sourceSystem: ImportSource,
  sourceKey: string,
  records: readonly MaterialisedRecord[]
): Promise<void> {
  if (!records.length) return
  await tx.importedRecord.createMany({
    data: records.map((r) => ({
      jobId,
      sourceSystem,
      sourceKey: r.sourceKey ?? sourceKey,
      recordType: r.recordType,
      recordId: r.recordId,
    })),
    skipDuplicates: true,
  })
}

/** The record is now someone's: undo keeps it. Cheap when the record was never imported (no row matches). */
export async function markTouched(
  db: Pick<Prisma.TransactionClient, 'importedRecord'>,
  recordType: $Enums.RecordType,
  recordId: string,
  reason: string
): Promise<number> {
  const r = await db.importedRecord.updateMany({
    where: { recordType, recordId, touchedAt: null, undoneAt: null },
    data: { touchedAt: new Date(), touchedReason: reason.slice(0, 200) },
  })
  return r.count
}

/** True when the subject, or its enquiry, came from an import and is untouched (and not undone). */
export async function isImportedUntouched(
  subject: { type?: $Enums.RecordType | null; id?: string | null; enquiryId?: string | null },
  db: Pick<Prisma.TransactionClient, 'importedRecord'> = opsDb
): Promise<boolean> {
  const or: Prisma.ImportedRecordWhereInput[] = []
  if (subject.type && subject.id) or.push({ recordType: subject.type, recordId: subject.id })
  if (subject.enquiryId) or.push({ recordType: 'enquiry', recordId: subject.enquiryId })
  if (!or.length) return false
  const hit = await db.importedRecord.findFirst({
    where: { OR: or, touchedAt: null, undoneAt: null },
    select: { id: true },
  })
  return hit !== null
}

/** Send gate check: an email about an untouched imported record never leaves. */
export async function importedRecordCheck(i: GateHookInput): Promise<string | null> {
  const row = await opsDb.outboundEmail.findUnique({
    where: { id: i.outboundId },
    select: { subjectType: true, subjectId: true, enquiryId: true },
  })
  if (!row) return null
  return (await isImportedUntouched({
    type: row.subjectType,
    id: row.subjectId,
    enquiryId: row.enquiryId,
  }))
    ? 'imported_record'
    : null
}

/** Called once where the send function loads (inngest/mail/send.ts). */
export function registerImportedRecordGate(): void {
  registerGateCheck('imported_record', importedRecordCheck)
}
