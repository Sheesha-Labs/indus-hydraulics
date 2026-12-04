/**
 * Three-way merge of two people's edits to the same proposal (S36-T03, board 222 "Conflict"). Each field is a
 * scalar, a set (recipients, suppliers) or a list keyed by id (lines). Scalars changed differently on both sides
 * conflict; sets take both sides' adds and removes; lists merge item by item. Pure.
 */
export type FieldKind = 'scalar' | 'set' | 'list'
export type FieldSpec = Readonly<Record<string, FieldKind>>
type Obj = Readonly<Record<string, unknown>>

export interface MergeConflict {
  path: string
  base: unknown
  mine: unknown
  theirs: unknown
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function mergeScalar(
  path: string,
  b: unknown,
  m: unknown,
  t: unknown,
  out: MergeConflict[]
): unknown {
  if (same(m, t)) return m
  if (same(m, b)) return t
  if (same(t, b)) return m
  out.push({ path, base: b, mine: m, theirs: t })
  return b
}

function mergeSet(b: unknown, m: unknown, t: unknown): unknown[] {
  const arr = (x: unknown) => (Array.isArray(x) ? x.map((v) => JSON.stringify(v)) : [])
  const base = new Set(arr(b))
  const mine = new Set(arr(m))
  const theirs = new Set(arr(t))
  const removed = new Set([...base].filter((v) => !mine.has(v) || !theirs.has(v)))
  const result = new Set([...base].filter((v) => !removed.has(v)))
  for (const v of [...mine, ...theirs]) if (!base.has(v)) result.add(v)
  return [...result].map((v) => JSON.parse(v) as unknown)
}

function mergeList(
  path: string,
  b: unknown,
  m: unknown,
  t: unknown,
  out: MergeConflict[]
): unknown[] {
  const byId = (x: unknown) =>
    new Map(
      (Array.isArray(x) ? x : []).map((i) => [String((i as { id?: unknown }).id), i as unknown])
    )
  const base = byId(b)
  const mine = byId(m)
  const theirs = byId(t)
  const ids = [...new Set([...mine.keys(), ...theirs.keys(), ...base.keys()])]
  const result: unknown[] = []
  for (const id of ids) {
    const inB = base.has(id)
    const inM = mine.has(id)
    const inT = theirs.has(id)
    if (inB && (!inM || !inT)) {
      // Removed on one side: removed, unless the other side changed it (then it is a conflict).
      const kept = inM ? mine.get(id) : theirs.get(id)
      if ((inM || inT) && !same(kept, base.get(id))) {
        out.push({
          path: `${path}[${id}]`,
          base: base.get(id),
          mine: mine.get(id) ?? null,
          theirs: theirs.get(id) ?? null,
        })
        result.push(base.get(id))
      }
      continue
    }
    if (!inB) {
      result.push(inM ? mine.get(id) : theirs.get(id))
      continue
    }
    result.push(mergeScalar(`${path}[${id}]`, base.get(id), mine.get(id), theirs.get(id), out))
  }
  return result
}

export function mergeProposalEdits(
  base: Obj,
  mine: Obj,
  theirs: Obj,
  spec: FieldSpec
): { merged: Record<string, unknown>; conflicts: MergeConflict[] } {
  const conflicts: MergeConflict[] = []
  const merged: Record<string, unknown> = {}
  const keys = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])
  for (const k of keys) {
    const kind = spec[k] ?? 'scalar'
    merged[k] =
      kind === 'set'
        ? mergeSet(base[k], mine[k], theirs[k])
        : kind === 'list'
          ? mergeList(k, base[k], mine[k], theirs[k], conflicts)
          : mergeScalar(k, base[k], mine[k], theirs[k], conflicts)
  }
  return { merged, conflicts }
}
