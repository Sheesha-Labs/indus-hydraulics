import ExcelJS from 'exceljs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { fillPricedSchedule } = await import('./priced-schedule')

/** A neutral buyer schedule made here (never a real buyer form): a title row, headers, two items and a formula. */
async function template(withPrice = true): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Someone Else'
  const ws = wb.addWorksheet('Schedule')
  ws.addRow(['SAMPLE BUYER CO · SCHEDULE OF PRICES'])
  ws.addRow(
    withPrice
      ? ['Item', 'Description', 'Qty', 'Unit price (AED)', 'Total (AED)', 'Make', 'Delivery']
      : ['Item', 'Description', 'Qty']
  )
  ws.addRow([1, 'Ball bearing 6316 C3', 40])
  ws.addRow([2, 'Gate valve 2 inch', 2])
  if (withPrice) ws.getCell('E4').value = { formula: 'C4*D4' }
  return new Uint8Array(await wb.xlsx.writeBuffer())
}

describe('priced schedule', () => {
  it('fills the mapped columns, keeps formulas and carries only the company in its properties', async () => {
    const r = await fillPricedSchedule(
      await template(),
      [
        { lineNo: 1, rate: 120.5, amount: 4820, make: 'Alpha Bearing Works', leadText: '4 weeks' },
        { lineNo: 2, rate: 900, amount: 1800, make: null, leadText: null },
      ],
      'Sample Company LLC'
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.filled).toBe(2)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(Buffer.from(r.bytes) as unknown as ArrayBuffer)
    const ws = wb.worksheets[0]!
    expect(ws.getCell('D3').value).toBe(120.5)
    expect(ws.getCell('E3').value).toBe(4820)
    expect(ws.getCell('F3').value).toBe('Alpha Bearing Works')
    expect(ws.getCell('G3').value).toBe('4 weeks')
    expect(ws.getCell('D4').value).toBe(900)
    expect(ws.getCell('E4').value).toMatchObject({ formula: 'C4*D4' })
    expect(wb.creator).toBe('Sample Company LLC')
    expect(wb.lastModifiedBy).toBe('Sample Company LLC')
  })

  it('never guesses columns: no unit price column asks for a mapping', async () => {
    const r = await fillPricedSchedule(await template(false), [], 'Sample Company LLC')
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/map them first/) })
  })
})
