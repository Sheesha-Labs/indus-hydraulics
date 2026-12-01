import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import sharp from 'sharp'
import type { CaptureCase } from '../cases'

/**
 * Renders a capture case to the file a supplier would send (S15-T01b): a PDF with a text layer, an XLSX sheet, a
 * scanned JPEG (SVG text rasterised, optionally blurred), or a plain email body. Written under $TMPDIR at eval time;
 * nothing generated is committed.
 */
export interface Rendered {
  filename: string
  path: string | null
  bytes: Uint8Array | null
  /** The email body when the case is a body, else a one-line covering note. */
  body: string
}

const OUT = join(process.env.TMPDIR ?? tmpdir(), 'indus-capture-eval')

async function pdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  lines.forEach((t, i) => page.drawText(t, { x: 36, y: 800 - i * 18, size: 9, font }))
  return doc.save()
}

async function xlsx(rows: string[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Quotation')
  for (const r of rows) ws.addRow(r)
  return new Uint8Array(await wb.xlsx.writeBuffer())
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function scan(lines: string[], blur: number): Promise<Uint8Array> {
  const h = 60 + lines.length * 34
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="${h}"><rect width="100%" height="100%" fill="#fbfaf6"/>${lines
    .map(
      (t, i) =>
        `<text x="40" y="${60 + i * 34}" font-family="Helvetica, Arial, sans-serif" font-size="22" fill="#222">${esc(t)}</text>`
    )
    .join('')}</svg>`
  let img = sharp(Buffer.from(svg)).rotate(0.6, { background: '#fbfaf6' })
  if (blur > 0.3) img = img.blur(blur)
  return new Uint8Array(await img.jpeg({ quality: 70 }).toBuffer())
}

export async function render(c: CaptureCase): Promise<Rendered> {
  mkdirSync(OUT, { recursive: true })
  const note = 'Please find our quotation attached.\n\nRegards'
  const save = (name: string, bytes: Uint8Array): Rendered => {
    const path = join(OUT, `${c.id}-${name}`)
    writeFileSync(path, bytes)
    return { filename: name, path, bytes, body: note }
  }
  switch (c.format) {
    case 'pdf':
      return save('quotation.pdf', await pdf(c.text))
    case 'xlsx':
      return save('quotation.xlsx', await xlsx(c.sheet ?? []))
    case 'image':
      return save('quotation-scan.jpg', await scan(c.text, c.blur ?? 0))
    case 'email':
      return { filename: 'Email body', path: null, bytes: null, body: c.text.join('\n') }
  }
}
