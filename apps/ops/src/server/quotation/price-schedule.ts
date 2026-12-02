import 'server-only'
import ExcelJS from 'exceljs'
import {
  matchScheduleRows,
  scheduleColumns,
  scheduleWrites,
  type ScheduleColumns,
  type ScheduleLine,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { sha256OfBytes } from '../documents/hash'
import { enquiryDenyList, scanClientBound } from '../identity/client-bound'
import { getCompanyLegalName } from '../settings/get'
import { OPS_BUCKETS, isOpsBucket } from '../storage/buckets'
import { getStorage } from '../storage/storage'
import type { TermsDiffer } from './document'
import { fillWorkbook } from './xlsx-fill'

/**
 * The client's own price schedule (S17-T08, board 161 card 3). Detection: one of the enquiry's spreadsheets (mapped
 * in S08) has a price column in its line table. Filling: our client-safe prices go into the mapped price, total,
 * delivery and remarks cells of a copy of the original; formulas are skipped and reported; the properties become
 * ours; the reverse identifier check runs on every string; the copy is stored as "<name> (Indus).xlsx" and attached
 * beside the PDF when the quotation is approved.
 */
export interface PriceScheduleSpec {
  fileId: string
  fileName: string
  sheet: string
  headerRow: number
  cols: ScheduleColumns
  rows: { r: number; lineNo: string | null }[]
}

async function bytesOf(bucket: string, path: string): Promise<Uint8Array | null> {
  if (!isOpsBucket(bucket)) return null
  const stream = await getStorage().openRead(bucket, path)
  if (!stream) return null
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function detectPriceSchedule(quotationId: string): Promise<PriceScheduleSpec | null> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: { enquiryId: true },
  })
  const files = await opsDb.intakeFile.findMany({
    where: { batch: { enquiryId: q.enquiryId }, kind: 'sheet', storedFileId: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: {
      filename: true,
      sheetMap: true,
      storedFile: { select: { id: true, bucket: true, path: true } },
    },
  })
  for (const f of files) {
    const map = f.sheetMap as {
      sheet: string
      headerRow: number
      columns: { c: string; target: string }[]
    } | null
    if (!map || !f.storedFile) continue
    const bytes = await bytesOf(f.storedFile.bucket, f.storedFile.path)
    if (!bytes) continue
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer)
    const ws = wb.getWorksheet(map.sheet) ?? wb.worksheets[0]
    if (!ws) continue
    const header: { c: string; v: string }[] = []
    ws.getRow(map.headerRow).eachCell((cell) => {
      const v = typeof cell.value === 'string' ? cell.value : String(cell.text ?? '')
      header.push({ c: cell.address.replace(/\d+$/, ''), v })
    })
    const cols = scheduleColumns(header)
    if (!cols.rate && !cols.amount) continue
    const desc = map.columns.find((c) => c.target === 'description')?.c
    const no = map.columns.find((c) => c.target === 'line_no')?.c
    const rows: PriceScheduleSpec['rows'] = []
    for (let r = map.headerRow + 1; r <= ws.rowCount; r++) {
      const d = desc ? ws.getCell(`${desc}${r}`).text.trim() : ''
      if (!d) continue
      rows.push({ r, lineNo: no ? ws.getCell(`${no}${r}`).text.trim() || null : null })
    }
    if (!rows.length) continue
    return {
      fileId: f.storedFile.id,
      fileName: f.filename,
      sheet: ws.name,
      headerRow: map.headerRow,
      cols,
      rows,
    }
  }
  return null
}

export async function fillClientPriceSchedule(
  quotationId: string,
  by: { id: string }
): Promise<{ fileId: string; written: number; skipped: { cell: string; why: string }[] }> {
  const spec = await detectPriceSchedule(quotationId)
  if (!spec) throw new SafeError('No client price schedule was found on this enquiry.')
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      enquiryId: true,
      termsDiffer: true,
      lines: {
        orderBy: { position: 'asc' },
        select: {
          lineNo: true,
          status: true,
          rate: true,
          amount: true,
          leadText: true,
          leadWeeks: true,
          notQuotedReason: true,
        },
      },
    },
  })
  const lines: ScheduleLine[] = q.lines.map((l) => ({
    lineNo: l.lineNo,
    status: l.status,
    rate: l.rate ? Number(l.rate.toDecimalPlaces(2).toString()) : null,
    amount: l.amount ? Number(l.amount.toDecimalPlaces(2).toString()) : null,
    leadText: l.leadWeeks ? `${l.leadWeeks.toDecimalPlaces(0).toString()} wks` : l.leadText,
    note: l.notQuotedReason,
  }))
  const writes = scheduleWrites(matchScheduleRows(spec.rows, lines), spec.cols)
  const source = await opsDb.storedFile.findUniqueOrThrow({
    where: { id: spec.fileId },
    select: { bucket: true, path: true },
  })
  const original = await bytesOf(source.bucket, source.path)
  if (!original) throw new SafeError('The client’s spreadsheet could not be read from storage.')
  const company = (await getCompanyLegalName()) ?? 'Indus'
  const filled = await fillWorkbook(
    original,
    { sheet: spec.sheet, writes },
    { company, author: company }
  )
  const deny = await enquiryDenyList(q.enquiryId)
  const scan = scanClientBound(filled.text, deny)
  if (scan.identity.length)
    throw new SafeError(
      `The filled schedule names a supplier: ${[...new Set(scan.identity.map((h) => `“${h.term}”`))].slice(0, 3).join(', ')}.`
    )
  const sha256 = sha256OfBytes(filled.bytes)
  const name = `${spec.fileName.replace(/\.xlsx?m?$/i, '')} (Indus).xlsx`
  const key = `quotations/${quotationId}/schedule/${sha256.slice(0, 16)}.xlsx`
  await getStorage().upload(
    OPS_BUCKETS.documents,
    key,
    filled.bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )
  const file = await opsDb.$transaction(async (tx) => {
    const existing = await tx.storedFile.findFirst({
      where: { bucket: OPS_BUCKETS.documents, path: key },
      select: { id: true },
    })
    const f =
      existing ??
      (await tx.storedFile.create({
        data: {
          bucket: OPS_BUCKETS.documents,
          path: key,
          filename: name,
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          sizeBytes: filled.bytes.length,
          sha256,
          source: 'generated',
          uploadedById: by.id,
        },
        select: { id: true },
      }))
    const d = (q.termsDiffer ?? {}) as TermsDiffer
    await tx.quotation.update({
      where: { id: quotationId },
      data: {
        termsDiffer: {
          ...d,
          priceSchedule: {
            fileId: spec.fileId,
            fileName: spec.fileName,
            sheet: spec.sheet,
            rows: spec.rows.length,
            filledFileId: f.id,
            filledName: name,
            skipped: filled.skipped,
          },
        } as unknown as Prisma.InputJsonValue,
      },
    })
    return f
  })
  return { fileId: file.id, written: filled.written, skipped: filled.skipped }
}

/** Once, when the quotation is first built: remember whether the client sent a schedule to fill (board 161). */
export async function rememberPriceSchedule(quotationId: string): Promise<boolean> {
  const spec = await detectPriceSchedule(quotationId)
  if (!spec) return false
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: { termsDiffer: true },
  })
  const d = (q.termsDiffer ?? {}) as TermsDiffer
  if (d.priceSchedule) return true
  await opsDb.quotation.update({
    where: { id: quotationId },
    data: {
      termsDiffer: {
        ...d,
        priceSchedule: {
          fileId: spec.fileId,
          fileName: spec.fileName,
          sheet: spec.sheet,
          rows: spec.rows.length,
        },
      } as unknown as Prisma.InputJsonValue,
    },
  })
  return true
}
