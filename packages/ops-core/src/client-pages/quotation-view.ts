import type { DocCell, EstimateDocument } from '../document/types'

/**
 * The online quotation (S18-T02, board 228, C36): what /q/<token> renders, built ONLY from the issued
 * `DocumentVersion.dataSnapshot` (the client-safe EstimateDocument frozen at approval), never from live quotation
 * rows. So the page shows exactly what the PDF shows: the template's client columns, the same totals, deviations
 * and terms. Every field is copied by name, never spread, so nothing outside this type can reach the browser;
 * `client-view.test.ts` proves no key names a supplier, cost, margin, landed figure, markup or internal note.
 */
export interface ClientCell {
  v: string
  sub?: string
  /** Columns a "Price to follow" or "Not quoted · reason" note spans. */
  span?: number
}

export interface ClientRow {
  cells: ClientCell[]
  /** Priced later or not quoted: the note spans the price columns. */
  pending: boolean
}

export interface ClientSection {
  label: string
  lines: string[]
}

export interface ClientQuotationView {
  /** "INDUS/Q26941", "INDUS/Q26941-R2". */
  number: string
  /** Printed date, "23 Sep 2026". */
  date: string
  /** "23 Oct 2026": printed, never a countdown. */
  validUntil: string | null
  preparedFor: { company: string; attention: string | null }
  preparedBy: string
  currency: string
  incoterm: string | null
  clientRef: string | null
  table: { cols: string[]; numeric: boolean[]; descCol: number; rows: ClientRow[] }
  totals: { label: string; value: string; grand: boolean }[]
  /** Deviations, assumptions, terms, VAT wording: in the document's order. */
  sections: ClientSection[]
  /** "This quotation is valid until 23 Oct 2026." */
  validityNote: string | null
}

const NUMERIC_COLS = new Set(['Qty', 'Rate', 'Amount', 'Wks', 'Tax', 'Unit price', 'Total'])
/** The PDF's compact header, said in full on the page. */
const PAGE_LABEL: Record<string, string> = { Wks: 'Delivery', UoM: 'Unit' }

const cell = (c: DocCell, weeks: boolean): ClientCell => {
  const v = weeks && /^\d+(\.\d+)?$/.test(c.v) ? `${c.v} wk` : c.v
  return {
    v,
    ...(c.sub ? { sub: c.sub } : c.bold ? { sub: c.bold } : {}),
    ...(c.span && c.span > 1 ? { span: c.span } : {}),
  }
}

function metaValue(doc: EstimateDocument, label: string): string | null {
  return doc.meta.find((m) => m.label === label)?.value ?? null
}

/** The "-R2" suffix the PDF prints after the number (ADR-15). */
function numberOf(doc: EstimateDocument): string {
  if (!doc.revision) return doc.no
  const r = doc.revision.replace(/^-?R?/i, '')
  return r && r !== '1' ? `${doc.no}-R${r}` : doc.no
}

export function buildClientQuotationView(doc: EstimateDocument): ClientQuotationView {
  const cols = doc.items.cols
  const weeksAt = cols.indexOf('Wks')
  const rows: ClientRow[] = doc.items.rows
    .filter((r) => r.flag !== 'gap')
    .map((r) => ({
      cells: r.cells.map((c, i) => cell(c, i === weeksAt && !(c.span && c.span > 1))),
      pending: r.flag === 'to-follow',
    }))
  const attention =
    doc.billTo.lines.find((l) => /^Attn:/i.test(l))?.replace(/^Attn:\s*/i, '') ?? null
  const sections: ClientSection[] = []
  let validityNote: string | null = null
  const terms: string[] = []
  for (const n of doc.notes) {
    // The bank block stays on the PDF only; the page sends nobody's account details over a link.
    if (n.part === 'bank' || n.label === 'Bank') continue
    if (n.label === 'Validity') {
      validityNote = n.text
      continue
    }
    if (n.part === 'terms') {
      terms.push(n.text)
      continue
    }
    const lines = n.text
      .split(' · ')
      .map((t) => t.trim())
      .filter(Boolean)
    const existing = sections.find((s) => s.label === n.label)
    if (existing) existing.lines.push(...lines)
    else sections.push({ label: n.label, lines })
  }
  if (terms.length) sections.push({ label: 'Terms', lines: terms })
  return {
    number: numberOf(doc),
    date: metaValue(doc, 'Date') ?? '',
    validUntil: metaValue(doc, 'Validity'),
    preparedFor: { company: doc.billTo.name, attention },
    preparedBy: doc.signer,
    currency: metaValue(doc, 'Currency') ?? '',
    incoterm: metaValue(doc, 'Incoterm'),
    clientRef: metaValue(doc, 'Your reference'),
    table: {
      cols: cols.map((c) => PAGE_LABEL[c] ?? c),
      numeric: cols.map((c) => NUMERIC_COLS.has(c)),
      descCol: Math.max(0, cols.indexOf('Item & description')),
      rows,
    },
    totals: doc.totals.map((t) => ({ label: t.label, value: t.value, grand: t.grand === true })),
    sections,
    validityNote,
  }
}

/** The snapshot is an issued quotation in the Estimate layout (anything else is not served on /q). */
export function isEstimateSnapshot(x: unknown): x is EstimateDocument {
  const d = x as Partial<EstimateDocument> | null
  return (
    !!d &&
    d.layout === 'estimate' &&
    d.kind === 'quotation' &&
    typeof d.no === 'string' &&
    !!d.items &&
    Array.isArray(d.items.rows) &&
    Array.isArray(d.totals) &&
    Array.isArray(d.notes) &&
    !!d.billTo
  )
}
