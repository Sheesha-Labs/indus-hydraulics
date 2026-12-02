import ExcelJS from 'exceljs'
import { describe, expect, it, vi } from 'vitest'
import {
  buildSupplierDenyList,
  matchScheduleRows,
  scanText,
  scheduleColumns,
  scheduleWrites,
  type ScheduleLine,
} from '@indus/ops-core'

vi.mock('server-only', () => ({}))

/**
 * S17-T08: a client's price schedule built here with neutral data (12 rows, a formula in the total column of one
 * row): our prices land in the mapped cells only; the formula is skipped and reported; nothing else changes; the
 * workbook's author and company become ours; the reverse identifier scan of every string finds nothing.
 */
async function fixture(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Client Buyer'
  wb.company = 'Sample Client LLC'
  const ws = wb.addWorksheet('Annex C')
  ws.getCell('A1').value = 'Annex C · Price schedule'
  ws.addRow([])
  ws.addRow([])
  ws.getRow(4).values = [
    'S/N',
    'Description',
    'Qty',
    'UoM',
    'Unit price',
    'Total price',
    'Delivery',
    'Remarks',
  ]
  for (let i = 1; i <= 12; i++)
    ws.getRow(4 + i).values = [i, `Item ${i}`, 2, 'EA', null, null, null, null]
  ws.getCell('F9').value = { formula: 'C9*E9' }
  ws.getCell('B5').font = { bold: true }
  return new Uint8Array(await wb.xlsx.writeBuffer())
}

describe('client price schedule', () => {
  it('finds the price columns in the header', () => {
    expect(
      scheduleColumns([
        { c: 'A', v: 'S/N' },
        { c: 'E', v: 'Unit price' },
        { c: 'F', v: 'Total price' },
        { c: 'G', v: 'Delivery' },
        { c: 'H', v: 'Remarks' },
      ])
    ).toEqual({ rate: 'E', amount: 'F', lead: 'G', remarks: 'H' })
  })

  it('writes only the mapped cells; a formula is skipped; properties are ours; the scan is clean', async () => {
    const lines: ScheduleLine[] = Array.from({ length: 12 }, (_, k) => ({
      lineNo: k + 1,
      status: k === 11 ? 'not_quoted' : k === 10 ? 'price_to_follow' : 'priced',
      rate: k >= 10 ? null : 100 + k,
      amount: k >= 10 ? null : (100 + k) * 2,
      leadText: k >= 10 ? null : '6 wks',
      note: k === 11 ? 'obsolete' : null,
    }))
    const rows = Array.from({ length: 12 }, (_, k) => ({ r: 5 + k, lineNo: String(k + 1) }))
    const writes = scheduleWrites(matchScheduleRows(rows, lines), {
      rate: 'E',
      amount: 'F',
      lead: 'G',
      remarks: 'H',
    })
    const { fillWorkbook } = await import('./xlsx-fill')
    const r = await fillWorkbook(
      await fixture(),
      { sheet: 'Annex C', writes },
      { company: 'Indus', author: 'Indus' }
    )
    expect(r.skipped).toEqual([{ cell: 'F9', why: 'holds a formula' }])
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(Buffer.from(r.bytes) as unknown as ArrayBuffer)
    const ws = wb.getWorksheet('Annex C')!
    expect(ws.getCell('E5').value).toBe(100)
    expect(ws.getCell('F5').value).toBe(200)
    expect(ws.getCell('G5').value).toBe('6 wks')
    expect((ws.getCell('F9').value as { formula: string }).formula).toBe('C9*E9')
    expect(ws.getCell('H15').value).toBe('Price to follow')
    expect(ws.getCell('H16').value).toBe('Not quoted · obsolete')
    expect(ws.getCell('B5').value).toBe('Item 1')
    expect(ws.getCell('B5').font?.bold).toBe(true)
    expect(ws.getCell('A1').value).toBe('Annex C · Price schedule')
    expect(wb.creator).toBe('Indus')
    expect(wb.company).toBe('Indus')
    const deny = buildSupplierDenyList([{ name: 'Example Valve Co', refs: ['Q-EX-1'] }])
    expect(scanText(r.text, deny)).toEqual([])
  })
})
