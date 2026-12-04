/**
 * Supplier order matching (S24-T05, board 71): our PO against the supplier's acknowledgement and proforma, cell by
 * cell. Pure.
 *
 *   matchLine      description by material and grade tokens (Stellite 6 vs Stellite 12 is a mismatch), quantity
 *                  exact, unit price to 2 dp, a later ready date a known change when already tracked, else a check
 *   matchTerms     an Incoterm that differs; a charge on their document that our PO does not carry (packing,
 *                  freight, documentation, bank) with its amount
 *   paymentGate    open only when every line and charge is in balance, accepted or resolved
 */
export type CellTone = 'in_balance' | 'mismatch' | 'check' | 'known_change' | 'missing'

export interface PoSideLine {
  position: number
  description: string
  qty: number
  unitPrice: number
  readyDate: string | null
}

export interface AckSideLine {
  position: number
  description: string | null
  qty: number | null
  unitPrice: number | null
  readyDate: string | null
}

export interface ChainIssue {
  field: 'description' | 'qty' | 'unit_price' | 'ready_date' | 'incoterm' | 'charge'
  position: number | null
  expected: string | null
  found: string | null
  amountDelta: number | null
  chainCell: string
  tone: Exclude<CellTone, 'in_balance'>
}

const GRADE =
  /\b(stellite\s*\d+|ss\s*\d{3}l?|\d{3}l?\s*ss|a\d{3}\s*[a-z]{0,3}\d*|f\d{2,3}|cf8m?|wcb|lcc|nbr|fkm|viton|ptfe|peek|cl\s*\d{3,4}|class\s*\d{3,4}|pn\s*\d{2,3})\b/gi
const tokens = (s: string) =>
  new Set(
    [...s.toLowerCase().replace(/\s+/g, ' ').matchAll(GRADE)].map((m) => m[0].replace(/\s+/g, ''))
  )

/** Material and grade tokens on both sides that disagree (only tokens that appear on at least one side). */
export function gradeMismatch(
  ours: string,
  theirs: string
): { expected: string; found: string } | null {
  const a = tokens(ours)
  const b = tokens(theirs)
  if (!a.size || !b.size) return null
  const missing = [...a].filter((t) => !b.has(t))
  const extra = [...b].filter((t) => !a.has(t))
  return missing.length && extra.length
    ? { expected: missing.join(', '), found: extra.join(', ') }
    : null
}

const money = (n: number) => n.toFixed(2)

export function matchLine(
  po: PoSideLine,
  ack: AckSideLine | null,
  knownReadyDates: ReadonlySet<number> = new Set()
): { tone: CellTone; issues: ChainIssue[] } {
  const cell = (f: string) => `line:${po.position}:${f}`
  if (!ack)
    return {
      tone: 'missing',
      issues: [
        {
          field: 'qty',
          position: po.position,
          expected: String(po.qty),
          found: null,
          amountDelta: null,
          chainCell: cell('qty'),
          tone: 'missing',
        },
      ],
    }
  const issues: ChainIssue[] = []
  if (ack.description) {
    const g = gradeMismatch(po.description, ack.description)
    if (g)
      issues.push({
        field: 'description',
        position: po.position,
        expected: g.expected,
        found: g.found,
        amountDelta: null,
        chainCell: cell('description'),
        tone: 'mismatch',
      })
  }
  if (ack.qty !== null && ack.qty !== po.qty)
    issues.push({
      field: 'qty',
      position: po.position,
      expected: String(po.qty),
      found: String(ack.qty),
      amountDelta: null,
      chainCell: cell('qty'),
      tone: 'mismatch',
    })
  if (ack.unitPrice !== null && money(ack.unitPrice) !== money(po.unitPrice))
    issues.push({
      field: 'unit_price',
      position: po.position,
      expected: money(po.unitPrice),
      found: money(ack.unitPrice),
      amountDelta: Math.round((ack.unitPrice - po.unitPrice) * (ack.qty ?? po.qty) * 100) / 100,
      chainCell: cell('unit_price'),
      tone: 'mismatch',
    })
  if (ack.readyDate && po.readyDate && ack.readyDate > po.readyDate)
    issues.push({
      field: 'ready_date',
      position: po.position,
      expected: po.readyDate,
      found: ack.readyDate,
      amountDelta: null,
      chainCell: cell('ready_date'),
      tone: knownReadyDates.has(po.position) ? 'known_change' : 'check',
    })
  const tone: CellTone = issues.some((i) => i.tone === 'mismatch')
    ? 'mismatch'
    : issues.some((i) => i.tone === 'check')
      ? 'check'
      : issues.length
        ? 'known_change'
        : 'in_balance'
  return { tone, issues }
}

export interface TermsSide {
  incoterm: string | null
  charges: Readonly<Record<string, number>>
}

export function matchTerms(po: TermsSide, theirs: TermsSide): ChainIssue[] {
  const out: ChainIssue[] = []
  const norm = (s: string | null) => (s ?? '').trim().toUpperCase().split(/\s+/)[0] ?? ''
  if (theirs.incoterm && po.incoterm && norm(theirs.incoterm) !== norm(po.incoterm))
    out.push({
      field: 'incoterm',
      position: null,
      expected: po.incoterm,
      found: theirs.incoterm,
      amountDelta: null,
      chainCell: 'terms:incoterm',
      tone: 'mismatch',
    })
  for (const [name, amount] of Object.entries(theirs.charges)) {
    if (!(amount > 0)) continue
    const ours = po.charges[name] ?? 0
    if (Math.abs(amount - ours) > 0.005)
      out.push({
        field: 'charge',
        position: null,
        expected: ours ? money(ours) : null,
        found: `${name} ${money(amount)}`,
        amountDelta: Math.round((amount - ours) * 100) / 100,
        chainCell: `charge:${name}`,
        tone: 'mismatch',
      })
  }
  return out
}

export type IssueStatus = 'open' | 'in_query' | 'resolved' | 'accepted'

export interface GateState {
  open: boolean
  linesMatched: number
  linesTotal: number
  chargesMatched: number
  chargesTotal: number
}

/** Open only when every line and charge is in balance, accepted or resolved (a known change does not hold it). */
export function paymentGate(
  lines: ReadonlyArray<{
    position: number
    issues: ReadonlyArray<{ chainCell: string; tone: ChainIssue['tone'] }>
  }>,
  charges: ReadonlyArray<{ chainCell: string }>,
  status: ReadonlyMap<string, IssueStatus>
): GateState {
  const cleared = (cellKey: string, tone?: ChainIssue['tone']) =>
    tone === 'known_change' || ['resolved', 'accepted'].includes(status.get(cellKey) ?? 'open')
  const linesMatched = lines.filter((l) =>
    l.issues.every((i) => cleared(i.chainCell, i.tone))
  ).length
  const chargesMatched = charges.filter((c) => cleared(c.chainCell)).length
  return {
    open: linesMatched === lines.length && chargesMatched === charges.length,
    linesMatched,
    linesTotal: lines.length,
    chargesMatched,
    chargesTotal: charges.length,
  }
}
