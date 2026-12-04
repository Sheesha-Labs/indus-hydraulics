import 'server-only'
import { buyerScheduleColumns } from '@indus/ops-core'
import ExcelJS from 'exceljs'

/**
 * The buyer's priced schedule (S32-T05): the XLSX the buyer issued, with the unit price, total, make and delivery
 * filled from an Owner-approved quotation (never a draft). Columns are found by their header words
 * (ops-core buyerScheduleColumns); without an item and a unit price column the schedule is not filled and the item
 * asks for a mapping: nothing is guessed. Formulas stay; values are numbers in the template's own format. The
 * file's core properties carry the company's name only.
 */
export interface ScheduleLine {
  lineNo: number
  rate: number | null
  amount: number | null
  make: string | null
  leadText: string | null
}

export type FillResult =
  { ok: true; bytes: Uint8Array; filled: number } | { ok: false; reason: string }

export async function fillPricedSchedule(
  template: Uint8Array,
  lines: readonly ScheduleLine[],
  company: string
): Promise<FillResult> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(Buffer.from(template) as unknown as ArrayBuffer)
  const ws = wb.worksheets.find((w) => w.rowCount > 1) ?? wb.worksheets[0]
  if (!ws) return { ok: false, reason: 'The schedule has no sheet' }
  const rows: string[][] = []
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    if (n > 20) return
    const cells: string[] = []
    row.eachCell({ includeEmpty: true }, (c, col) => {
      cells[col - 1] = String(c.text ?? '')
    })
    rows[n - 1] = cells
  })
  const cols = buyerScheduleColumns(rows.map((r) => r ?? []))
  if (!cols)
    return {
      ok: false,
      reason: 'The schedule’s item and unit price columns were not found; map them first',
    }
  const byNo = new Map(lines.map((l) => [l.lineNo, l]))
  let filled = 0
  ws.eachRow((row, n) => {
    if (n <= cols.headerRow + 1) return
    const raw = row.getCell(cols.item + 1).value
    const no = Number(typeof raw === 'object' && raw && 'result' in raw ? raw.result : raw)
    const l = Number.isInteger(no) ? byNo.get(no) : undefined
    if (!l || l.rate === null) return
    const price = row.getCell(cols.unitPrice + 1)
    if (!(price.value && typeof price.value === 'object' && 'formula' in price.value))
      price.value = l.rate
    if (cols.total !== null && l.amount !== null) {
      const total = row.getCell(cols.total + 1)
      if (!(total.value && typeof total.value === 'object' && 'formula' in total.value))
        total.value = l.amount
    }
    if (cols.make !== null && l.make) row.getCell(cols.make + 1).value = l.make
    if (cols.delivery !== null && l.leadText) row.getCell(cols.delivery + 1).value = l.leadText
    filled += 1
  })
  wb.creator = company
  wb.lastModifiedBy = company
  wb.company = company
  wb.manager = ''
  wb.title = ''
  wb.subject = ''
  wb.keywords = ''
  wb.description = ''
  return { ok: true, bytes: new Uint8Array(await wb.xlsx.writeBuffer()), filled }
}
