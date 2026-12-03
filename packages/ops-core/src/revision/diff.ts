/**
 * A client's revision against the enquiry's current lines (S23-T01, board 24). Each revised line is matched to a
 * current line by the client's part number, then by line number, then by description similarity; a tie or a weak
 * match is never guessed: it goes to `unsure` for a person. What is left over on either side is added or removed.
 * Pure.
 */

export type RevisionChange =
  'unchanged' | 'qty_up' | 'qty_down' | 'added' | 'removed' | 'spec_changed'

export interface CurrentLine {
  lineId: string
  lineNo: number
  description: string
  clientPartNo: string | null
  qty: number
  uom: string
  specNotes: string | null
}

export interface RevisedLine {
  /** Set when a person entered the revision against a known line. */
  lineId?: string | null
  lineNo?: number | null
  clientPartNo?: string | null
  description: string
  qty: number
  uom?: string | null
  specNotes?: string | null
}

export interface RevisionDiffRow {
  /** The current line, or null for an added line. */
  lineId: string | null
  lineNo: number | null
  item: string
  clientPartNo: string | null
  r1Qty: number | null
  r2Qty: number | null
  uom: string
  change: RevisionChange
  specAfter: string | null
  /** How the revised line was matched (null for removed rows). */
  matchedBy: 'id' | 'part_no' | 'line_no' | 'description' | null
}

export interface RevisionDiff {
  rows: RevisionDiffRow[]
  /** Revised lines that could match more than one current line, or none well enough to say. */
  unsure: Array<{ revised: RevisedLine; candidates: number[] }>
  counts: Record<RevisionChange, number>
}

const norm = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const partKey = (s: string | null | undefined) => norm(s).replace(/\s+/g, '')

function tokens(s: string): Set<string> {
  return new Set(norm(s).split(' ').filter(Boolean))
}

/** Jaccard similarity of the two descriptions' word sets. */
export function similarity(a: string, b: string): number {
  const x = tokens(a)
  const y = tokens(b)
  if (!x.size || !y.size) return 0
  let both = 0
  for (const t of x) if (y.has(t)) both += 1
  return both / (x.size + y.size - both)
}

/** A description match must clear this and beat the runner-up by MARGIN, or it is Unsure. */
export const SIMILARITY_FLOOR = 0.6
export const SIMILARITY_MARGIN = 0.15

function changeOf(cur: CurrentLine, rev: RevisedLine): RevisionChange {
  const spec = rev.specNotes ?? null
  if (spec !== null && norm(spec) !== norm(cur.specNotes)) return 'spec_changed'
  if (rev.qty > cur.qty) return 'qty_up'
  if (rev.qty < cur.qty) return 'qty_down'
  return 'unchanged'
}

export function diffRevision(
  current: readonly CurrentLine[],
  revised: readonly RevisedLine[]
): RevisionDiff {
  const free = new Map(current.map((l) => [l.lineId, l]))
  const matched: Array<{ cur: CurrentLine; rev: RevisedLine; by: RevisionDiffRow['matchedBy'] }> =
    []
  const unsure: RevisionDiff['unsure'] = []
  const added: RevisedLine[] = []
  const take = (cur: CurrentLine, rev: RevisedLine, by: RevisionDiffRow['matchedBy']) => {
    free.delete(cur.lineId)
    matched.push({ cur, rev, by })
  }

  // Pass 1: ids, part numbers and line numbers (exact, unique).
  const rest: RevisedLine[] = []
  for (const rev of revised) {
    if (rev.lineId && free.has(rev.lineId)) {
      take(free.get(rev.lineId)!, rev, 'id')
      continue
    }
    const pk = partKey(rev.clientPartNo)
    if (pk) {
      const hits = [...free.values()].filter((l) => partKey(l.clientPartNo) === pk)
      if (hits.length === 1) {
        take(hits[0]!, rev, 'part_no')
        continue
      }
      if (hits.length > 1) {
        unsure.push({ revised: rev, candidates: hits.map((h) => h.lineNo) })
        continue
      }
    }
    if (rev.lineNo != null) {
      const hit = [...free.values()].find((l) => l.lineNo === rev.lineNo)
      // A line number alone is trusted only when the description does not contradict it.
      if (hit && (similarity(hit.description, rev.description) >= 0.3 || !norm(rev.description))) {
        take(hit, rev, 'line_no')
        continue
      }
    }
    rest.push(rev)
  }

  // Pass 2: descriptions, best match only when clear.
  for (const rev of rest) {
    const scored = [...free.values()]
      .map((l) => ({ l, s: similarity(l.description, rev.description) }))
      .sort((a, b) => b.s - a.s)
    const [best, next] = scored
    if (best && best.s >= SIMILARITY_FLOOR && (!next || best.s - next.s >= SIMILARITY_MARGIN))
      take(best.l, rev, 'description')
    else if (best && best.s >= SIMILARITY_FLOOR)
      unsure.push({
        revised: rev,
        candidates: scored.filter((x) => best.s - x.s < SIMILARITY_MARGIN).map((x) => x.l.lineNo),
      })
    else added.push(rev)
  }

  const rows: RevisionDiffRow[] = [
    ...matched.map(({ cur, rev, by }) => ({
      lineId: cur.lineId,
      lineNo: cur.lineNo,
      item: cur.description,
      clientPartNo: cur.clientPartNo,
      r1Qty: cur.qty,
      r2Qty: rev.qty,
      uom: cur.uom,
      change: changeOf(cur, rev),
      specAfter: rev.specNotes ?? null,
      matchedBy: by,
    })),
    ...[...free.values()].map((cur) => ({
      lineId: cur.lineId,
      lineNo: cur.lineNo,
      item: cur.description,
      clientPartNo: cur.clientPartNo,
      r1Qty: cur.qty,
      r2Qty: null,
      uom: cur.uom,
      change: 'removed' as const,
      specAfter: null,
      matchedBy: null,
    })),
    ...added.map((rev) => ({
      lineId: null,
      lineNo: null,
      item: rev.description,
      clientPartNo: rev.clientPartNo ?? null,
      r1Qty: null,
      r2Qty: rev.qty,
      uom: rev.uom ?? 'pcs',
      change: 'added' as const,
      specAfter: rev.specNotes ?? null,
      matchedBy: null,
    })),
  ].sort((a, b) => (a.lineNo ?? 1e9) - (b.lineNo ?? 1e9))
  // Unsure lines that are not resolved leave their candidates in place (not removed).
  const held = new Set(unsure.flatMap((u) => u.candidates))
  const kept = rows.filter(
    (r) => !(r.change === 'removed' && r.lineNo !== null && held.has(r.lineNo))
  )
  const counts = {
    unchanged: 0,
    qty_up: 0,
    qty_down: 0,
    added: 0,
    removed: 0,
    spec_changed: 0,
  } as Record<RevisionChange, number>
  for (const r of kept) counts[r.change] += 1
  return { rows: kept, unsure, counts }
}

/** "4 changes" — everything but unchanged rows. */
export function changeCount(d: Pick<RevisionDiff, 'counts'>): number {
  return Object.entries(d.counts).reduce((n, [k, v]) => (k === 'unchanged' ? n : n + v), 0)
}
