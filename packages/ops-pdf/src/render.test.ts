import {
  buildOa,
  buildQuotation,
  createClientSafeOrderDoc,
  createClientSafeQuotation,
  estimatePageLabel,
  housePageLabel,
  paginate,
  type DocumentData,
  type Letterhead,
} from '@indus/ops-core'
import * as F from '@indus/ops-core/src/document/__fixtures__/inputs'
import { Font } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'
import { NEUTRAL_LETTERHEAD, renderFixtures } from './__fixtures__/documents'
import { renderDocumentPdf } from './render'

/**
 * The PDF renderer (S11-T02): every kind renders, paginates with "Page n of N" on every page, repeats the line
 * table's header on page 2, prints the "-R2" label, carries "DRAFT" only when asked, keeps client and supplier
 * names out of the metadata, and embeds Geist (and Instrument Serif where a house title is drawn).
 */

type Pdf = { pages: string[]; info: Record<string, unknown> }

async function read(bytes: Uint8Array): Promise<Pdf> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await lib.getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  }).promise
  const pages: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const tc = await (await doc.getPage(n)).getTextContent()
    pages.push(tc.items.map((i) => ('str' in i ? i.str : '')).join(''))
  }
  const info = (await doc.getMetadata()).info as Record<string, unknown>
  await doc.destroy()
  return { pages, info }
}

const latin1 = (b: Uint8Array) => Buffer.from(b).toString('latin1')

describe('renderDocumentPdf', () => {
  const fixtures = renderFixtures()

  it('renders every kind with its page label on each page and clean metadata', async () => {
    for (const f of fixtures) {
      const bytes = await renderDocumentPdf(f.data, f.letterhead, {}, { draft: f.draft ?? false })
      const pdf = await read(bytes)
      expect(pdf.pages.length, f.name).toBeGreaterThan(0)
      const label = (n: number) =>
        f.data.layout === 'estimate'
          ? estimatePageLabel(n, pdf.pages.length)
          : housePageLabel(n, pdf.pages.length)
      pdf.pages.forEach((text, i) =>
        expect(text, `${f.name} page ${i + 1}`).toContain(label(i + 1))
      )
      expect(pdf.info.Author).toBe('Example Trading LLC')
      expect(pdf.info.Subject ?? '').toBe('')
      const meta = JSON.stringify(pdf.info).toLowerCase()
      expect(meta).not.toContain('sample client')
      expect(meta).not.toContain('example valve')
      expect(String(pdf.info.Title)).toMatch(/·/)
    }
  }, 60_000)

  it('the C37 quotation: -R2, the total, two pages, Draft only on the preview', async () => {
    const issued = fixtures.find((f) => f.name === 'quotation-c37')!
    const pdf = await read(await renderDocumentPdf(issued.data, issued.letterhead))
    const all = pdf.pages.join('\n')
    expect(pdf.pages).toHaveLength(2)
    expect(all).toContain('INDUS/Q10001-R2')
    expect(all).toContain('157,587.08')
    expect(all).toContain('Not quoted · Discontinued by the maker')
    expect(all).not.toContain('DRAFT')
    expect(pdf.info.Title).toBe('INDUS/Q10001-R2 · QUOTATION')
    const preview = fixtures.find((f) => f.name === 'quotation-draft')!
    const draft = await read(
      await renderDocumentPdf(preview.data, preview.letterhead, {}, { draft: true })
    )
    expect(draft.pages.every((p) => p.includes('DRAFT'))).toBe(true)
    // S28-T07: a reissued document's cancelled version carries CANCELLED on every page, never DRAFT.
    const cancelled = await read(
      await renderDocumentPdf(preview.data, preview.letterhead, {}, { watermark: 'CANCELLED' })
    )
    expect(cancelled.pages.every((p) => p.includes('CANCELLED'))).toBe(true)
    expect(cancelled.pages.some((p) => p.includes('DRAFT'))).toBe(false)
  }, 30_000)

  it('a long table repeats its header on the next page, with the number in the running header', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => ({ ...F.C37_LINES[i % 10]!, lineNo: i + 1 }))
    const data: DocumentData = buildQuotation(
      createClientSafeQuotation({ ...F.QUOTATION, lines }),
      F.CTX
    )
    const pdf = await read(await renderDocumentPdf(data, NEUTRAL_LETTERHEAD))
    expect(pdf.pages.length).toBeGreaterThanOrEqual(2)
    expect(pdf.pages[1]).toContain('Item & description')
    expect(pdf.pages[1]).toContain('QUOTATION # INDUS/Q10001-R2')
    expect(pdf.pages[0]).not.toContain('QUOTATION # INDUS/Q10001-R2')
  }, 30_000)

  it('screen and PDF agree on pages: no paginated page ever spills (1, 9, 12, 40 lines; long house table)', async () => {
    const quotes = [1, 9, 12, 40].map((n) =>
      buildQuotation(
        createClientSafeQuotation({
          ...F.QUOTATION,
          lines: Array.from({ length: n }, (_, i) => ({ ...F.C37_LINES[i % 12]!, lineNo: i + 1 })),
        }),
        F.CTX
      )
    )
    const oa = buildOa(
      createClientSafeOrderDoc({
        ...F.OA,
        lines: Array.from({ length: 30 }, (_, i) => ({ ...F.OA.lines[0]!, lineNo: i + 1 })),
      }),
      F.CTX
    )
    const counts: string[] = []
    for (const d of [...quotes, oa, ...fixtures.map((f) => f.data)]) {
      const expected = paginate(d).length
      const pdf = await read(await renderDocumentPdf(d, NEUTRAL_LETTERHEAD))
      counts.push(`${d.kind}:${expected}/${pdf.pages.length}`)
      expect(pdf.pages.length, `${d.kind} ${d.no}`).toBe(expected)
    }
    expect(paginate(quotes[0]!).length).toBe(1)
    expect(paginate(quotes[3]!).length).toBeGreaterThan(1)
  }, 120_000)

  it('embeds Geist, and Instrument Serif for the house titles; no other family', async () => {
    const oa = fixtures.find((f) => f.name === 'oa')!
    const raw = latin1(await renderDocumentPdf(oa.data, oa.letterhead))
    const families = [...raw.matchAll(/\/BaseFont\s*\/[A-Z]{6}\+([A-Za-z-]+)/g)].map((m) => m[1])
    expect(families.some((f) => f!.startsWith('Geist'))).toBe(true)
    expect(families.some((f) => f!.startsWith('InstrumentSerif'))).toBe(true)
    expect(families.every((f) => /^(Geist|InstrumentSerif)/.test(f!))).toBe(true)
  }, 30_000)

  it('renders the 12-line quotation in under 1.5 s once warm', async () => {
    const q = fixtures.find((f) => f.name === 'quotation-c37')!
    await renderDocumentPdf(q.data, q.letterhead)
    const t = performance.now()
    await renderDocumentPdf(q.data, q.letterhead)
    expect(performance.now() - t).toBeLessThan(1500)
  }, 30_000)

  it('draws a bank gap, not an empty block, when no bank lines are confirmed', async () => {
    const oa = fixtures.find((f) => f.name === 'oa')!
    const noBank: Letterhead = { ...oa.letterhead, bank: { lines: [] } }
    const pdf = await read(await renderDocumentPdf(oa.data, noBank))
    expect(pdf.pages[0]).toContain('Bank details to follow')
  }, 30_000)

  it('opens new font objects for every render (a cached glyph once lost its text in the next PDF)', async () => {
    const q = fixtures.find((f) => f.name === 'quotation-c37')!
    const semibold = () =>
      (Font.getRegisteredFonts() as Record<string, { sources: { data: unknown }[] }>)['Geist']!
        .sources[2]!.data
    await renderDocumentPdf(q.data, q.letterhead)
    const first = semibold()
    await renderDocumentPdf(q.data, q.letterhead)
    expect(first).toBeTruthy()
    expect(semibold()).not.toBe(first)
    const text = (await read(await renderDocumentPdf(q.data, q.letterhead))).pages.join(' ')
    expect(text).toContain('157,587.08')
    // eslint-disable-next-line no-control-regex
    expect(text).not.toMatch(/[\u0000-\u0008\u000e-\u001f]/)
  }, 60_000)
})
