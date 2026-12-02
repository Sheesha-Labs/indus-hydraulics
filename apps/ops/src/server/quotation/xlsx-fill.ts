import 'server-only'
import ExcelJS from 'exceljs'
import type { ScheduleWrite } from '@indus/ops-core'

/**
 * Write planned values into the client's own workbook (S17-T08). Only the planned cells change; a cell that holds a
 * formula is skipped and reported, never overwritten; formatting is left as the client made it (exceljs keeps the
 * cell's style when only its value changes). The document properties (author, company, last modified by) become
 * ours, so nothing of who prepared the original travels back in them.
 */
export interface FillResult {
  bytes: Uint8Array
  written: number
  skipped: { cell: string; why: string }[]
  /** Every string in the filled workbook and its properties, for the reverse identifier check. */
  text: string
}

export async function fillWorkbook(
  input: Uint8Array,
  plan: { sheet: string; writes: readonly ScheduleWrite[] },
  meta: { company: string; author: string }
): Promise<FillResult> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(Buffer.from(input) as unknown as ArrayBuffer)
  const ws = wb.getWorksheet(plan.sheet) ?? wb.worksheets[0]
  if (!ws) throw new Error('The workbook has no sheet')
  const skipped: FillResult['skipped'] = []
  let written = 0
  for (const w of plan.writes) {
    const cell = ws.getCell(`${w.c}${w.r}`)
    if (
      cell.formula ||
      (typeof cell.value === 'object' && cell.value !== null && 'formula' in cell.value)
    ) {
      skipped.push({ cell: cell.address, why: 'holds a formula' })
      continue
    }
    cell.value = w.value
    written += 1
  }
  wb.creator = meta.author
  wb.lastModifiedBy = meta.author
  wb.company = meta.company
  wb.manager = ''
  wb.modified = new Date()
  const out = new Uint8Array(await wb.xlsx.writeBuffer())
  const strings: string[] = [meta.author, meta.company]
  for (const s of wb.worksheets)
    s.eachRow((row) =>
      row.eachCell((c) => {
        if (typeof c.value === 'string') strings.push(c.value)
        else if (c.value && typeof c.value === 'object' && 'richText' in c.value)
          strings.push((c.value.richText as { text: string }[]).map((t) => t.text).join(''))
      })
    )
  return { bytes: out, written, skipped, text: strings.join('\n') }
}
