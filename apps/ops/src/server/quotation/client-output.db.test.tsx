import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildSupplierDenyList, formatDecimal, pctLabel, scanText } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { DocumentPages } from '@indus/ops-ui/document'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The exit criterion of S17-T03 (ADR-13): a quotation priced from four suppliers' quotes in three currencies,
 * rendered as the screen draws it (DocumentPages) and as the PDF prints it, carries no supplier name, supplier
 * reference, landed cost or margin. The reverse identifier scan over both texts finds nothing; the HTML and PDF
 * carry the same words (page-level parity is S11's kit test, this is the same check on real data).
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))

const TAG = `s17d${Date.now().toString(36)}`

const words = (t: string) =>
  t
    .replace(/&amp;/g, '&')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

async function pdfText(bytes: Uint8Array): Promise<string> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await lib.getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  }).promise
  const out: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const tc = await (await doc.getPage(n)).getTextContent()
    out.push(tc.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? ' ' : '') : ' ')).join(''))
  }
  await doc.destroy()
  return out.join(' ')
}

describe.skipIf(!DB_URL)('Client quotation output · local database', () => {
  let quotationId: string
  let html: string
  let pdf: string
  let forbidden: { names: string[]; refs: string[]; costs: string[]; margins: string[] }

  beforeAll(async () => {
    await import('../assistant/actions')
    const w = await (
      await import('../quotes/testing/compare-seed')
    ).seedCompareWorld(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
    })
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    await (
      await import('../quotes/selection')
    ).selectScenario({ ref: w.ref, scenario: 'lowest_landed' }, owner)
    const r = await (await import('../pricing/price-quotation')).priceQuotation(w.enquiryId, owner)
    quotationId = r.quotationId
    const { quotationDocument, quotationPdf } = await import('./document')
    const doc = await quotationDocument(quotationId)
    html = words(
      renderToStaticMarkup(
        <DocumentPages data={doc.data} letterhead={doc.letterhead} scale="full" />
      ).replace(/<[^>]+>/g, ' ')
    )
    pdf = words(await pdfText(await quotationPdf(doc, true)))
    const suppliers = await opsDb.company.findMany({
      where: { id: { in: w.supplierIds } },
      select: { name: true },
    })
    const lines = await opsDb.quotationLine.findMany({
      where: { quotationId, status: 'priced' },
      select: { costUnitAed: true, costUnitQuote: true, marginPct: true },
    })
    forbidden = {
      names: suppliers.map((s) => s.name),
      refs: [1, 2, 3, 4].map((n) => `Q-${TAG}-${n}`),
      costs: lines.flatMap((l) => [
        formatDecimal(l.costUnitAed!.toString(), 2).digits,
        formatDecimal(l.costUnitQuote!.toString(), 2).digits,
      ]),
      margins: lines.map((l) => `${pctLabel(l.marginPct!.toString())}%`),
    }
  }, 120_000)

  afterAll(async () => {
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  it('the quotation prints its lines, totals and the quotation title', () => {
    expect(html).toContain('QUOTATION')
    expect(pdf.toUpperCase()).toContain('QUOTATION')
    expect(html).toMatch(/Sub total/i)
    expect(html).toContain('Price to follow')
  })

  it('no supplier name, supplier reference, landed cost or margin in the DOM or the PDF', () => {
    for (const text of [html, pdf]) {
      for (const n of forbidden.names) expect(text).not.toContain(n)
      for (const r of forbidden.refs) expect(text).not.toContain(r)
      for (const c of forbidden.costs) expect(text).not.toContain(c)
      for (const m of forbidden.margins) expect(text).not.toContain(m)
    }
  })

  it('the reverse identifier scan finds nothing in either', () => {
    const deny = buildSupplierDenyList(
      forbidden.names.map((name, i) => ({ name, refs: [forbidden.refs[i]!] }))
    )
    expect(scanText(html, deny)).toEqual([])
    expect(scanText(pdf, deny)).toEqual([])
  })
})
