/**
 * What a quotation revision changed (S23-T02, board 159): computed in code from the two quotations' lines, never
 * by a model. The Changes from R<n-1> note prints the same sentences in the HTML and the PDF (one DocumentData,
 * ADR-14), and the board's diff lists them.
 */

export interface QuotationRevisionSideLine {
  lineNo: number
  description: string
  qty: number
  uom: string
  /** Our unit rate; null for "price to follow" or not quoted. */
  rate: number | null
  status: 'priced' | 'price_to_follow' | 'not_quoted'
}

export interface QuotationRevisionSide {
  number: string
  date: string | null
  revision: number
  total: number
  currency: string
  lines: readonly QuotationRevisionSideLine[]
}

export type RevisionChangeField = 'added' | 'removed' | 'qty' | 'unit_price' | 'priced' | 'total'

export interface RevisionChangeRow {
  lineNo: number | null
  field: RevisionChangeField
  was: string | null
  now: string | null
  text: string
}

export interface RevisionMeta {
  title: string
  supersedes: string
  changes: RevisionChangeRow[]
  noteLabel: string
  noteText: string
}

const n = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 })
const money = (v: number) =>
  v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function buildRevisionMeta(
  prev: QuotationRevisionSide,
  cur: QuotationRevisionSide
): RevisionMeta {
  const rows: RevisionChangeRow[] = []
  const before = new Map(prev.lines.map((l) => [l.lineNo, l]))
  const after = new Map(cur.lines.map((l) => [l.lineNo, l]))
  const nos = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b)
  for (const no of nos) {
    const a = before.get(no)
    const b = after.get(no)
    if (!a && b) {
      rows.push({
        lineNo: no,
        field: 'added',
        was: null,
        now: `${n(b.qty)} ${b.uom}`,
        text: `Line ${no} added: ${b.description}, ${n(b.qty)} ${b.uom}`,
      })
      continue
    }
    if (a && !b) {
      rows.push({
        lineNo: no,
        field: 'removed',
        was: `${n(a.qty)} ${a.uom}`,
        now: null,
        text: `Line ${no} removed: ${a.description}`,
      })
      continue
    }
    if (!a || !b) continue
    if (b.status === 'not_quoted' && a.status !== 'not_quoted') {
      rows.push({
        lineNo: no,
        field: 'removed',
        was: `${n(a.qty)} ${a.uom}`,
        now: null,
        text: `Line ${no} no longer quoted`,
      })
      continue
    }
    if (a.qty !== b.qty)
      rows.push({
        lineNo: no,
        field: 'qty',
        was: n(a.qty),
        now: n(b.qty),
        text: `Line ${no} quantity ${n(a.qty)} → ${n(b.qty)} ${b.uom}`,
      })
    if (a.status !== 'priced' && b.status === 'priced' && b.rate !== null)
      rows.push({
        lineNo: no,
        field: 'priced',
        was: 'Price to follow',
        now: money(b.rate),
        text: `Line ${no} priced: ${cur.currency} ${money(b.rate)} each (was to follow)`,
      })
    else if (a.rate !== null && b.rate !== null && a.rate !== b.rate)
      rows.push({
        lineNo: no,
        field: 'unit_price',
        was: money(a.rate),
        now: money(b.rate),
        text: `Line ${no} unit price ${money(a.rate)} → ${money(b.rate)}`,
      })
  }
  if (prev.total !== cur.total)
    rows.push({
      lineNo: null,
      field: 'total',
      was: money(prev.total),
      now: money(cur.total),
      text: `Total ${cur.currency} ${money(prev.total)} → ${money(cur.total)}`,
    })
  const supersedes = `R${prev.revision} (${prev.number}${prev.date ? ` dated ${prev.date}` : ''})`
  return {
    title: `Revision ${cur.revision} — supersedes R${prev.revision}${prev.date ? ` dated ${prev.date}` : ''}`,
    supersedes,
    changes: rows,
    noteLabel: `Changes from R${prev.revision}`,
    noteText: rows.length
      ? `Supersedes ${supersedes}. ${rows.map((r) => r.text).join('. ')}.`
      : `Supersedes ${supersedes}. No change to lines or prices.`,
  }
}
