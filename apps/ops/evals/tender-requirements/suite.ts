import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import sharp from 'sharp'
import {
  readTenderDocument,
  resolveRequirementSpans,
} from '../../src/server/assistant/actions/tender-requirements'
import { PROMPT_VERSION } from '../../src/server/assistant/prompts/tender-requirements.v1'
import type { ActionAi } from '../../src/server/assistant/types'
import { parseBytes } from '../../src/server/intake/parse/index'
import { TENDER_CASES, type TenderCase } from './cases'
import { scoreTender, type CaseResult } from './scorer'

/**
 * The tender_requirements suite (S32-T02): each synthetic tender document rendered to its file, read by the same
 * core the action uses (S08 readers and chunks, tender_requirements@1, escalation), and every quote resolved by
 * the same span resolver. Run by hand, never in CI:
 *
 *   bun run --filter @indus/ops eval -- --suite tender-requirements
 */
export { PROMPT_VERSION as TENDER_REQUIREMENTS_PROMPT }

const OUT = join(process.env.TMPDIR ?? tmpdir(), 'indus-tender-eval')
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function render(c: TenderCase): Promise<Uint8Array> {
  if (c.format === 'pdf') {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    for (const lines of c.pages) {
      const page = doc.addPage([595, 842])
      lines.forEach((t, i) => page.drawText(t, { x: 36, y: 800 - i * 18, size: 9, font }))
    }
    return doc.save()
  }
  if (c.format === 'xlsx') {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Annex C')
    for (const r of c.pages[0]!) ws.addRow(r.split(' | '))
    return new Uint8Array(await wb.xlsx.writeBuffer())
  }
  const lines = c.pages[0]!
  const h = 60 + lines.length * 34
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="${h}"><rect width="100%" height="100%" fill="#fbfaf6"/>${lines
    .map(
      (t, i) =>
        `<text x="40" y="${60 + i * 34}" font-family="Helvetica, Arial, sans-serif" font-size="22" fill="#222">${esc(t)}</text>`
    )
    .join('')}</svg>`
  return new Uint8Array(await sharp(Buffer.from(svg)).jpeg({ quality: 75 }).toBuffer())
}

export async function runTenderSuite(ai: ActionAi, only?: string) {
  mkdirSync(OUT, { recursive: true })
  const results: CaseResult[] = []
  for (const c of TENDER_CASES.filter((x) => !only || x.id === only)) {
    const bytes = await render(c)
    writeFileSync(join(OUT, c.filename), bytes)
    const doc = await parseBytes(bytes, c.filename)
    const r = await readTenderDocument(doc, bytes, ai, 'Friday, 7 November 2025')
    if (!r.ok || r.out.failure) {
      results.push({ id: c.id, expected: c.expected, rows: [] })
      continue
    }
    const spans = resolveRequirementSpans(
      doc,
      '00000000-0000-0000-0000-000000000000',
      r.out.requirements
    )
    results.push({
      id: c.id,
      expected: c.expected,
      rows: r.out.requirements.map((q, i) => ({
        category: q.category,
        text: `${q.text} ${q.quote}`,
        page: q.page,
        unsure: !!q.unsure.trim(),
        resolved: spans[i]!.resolved !== 'unresolved',
      })),
    })
  }
  return { score: scoreTender(results), results }
}
