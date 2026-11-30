/**
 * Trade groups (S12-T02, board 134, action #9): lines that go to the same kind of supplier travel together under
 * one IH-RFQ ref. Pure.
 *
 *   proposeGroups  same trade → one group, in order of the first line; a line without a known trade goes to
 *                  "Unsorted" and is never guessed into a group (the model may suggest a trade for it, and code
 *                  accepts only a trade that exists).
 *   moveLine / splitGroup / mergeGroups   the person's edits; a merge keeps the ref of the larger group (more
 *                  lines; on a tie the older ref) and the other ref is released when nothing was sent.
 */
export interface GroupingLine {
  id: string
  no: number
  tradeId: string | null
}

export interface GroupingTrade {
  id: string
  name: string
}

export interface ProposedGroup {
  key: string
  name: string
  tradeId: string | null
  lineIds: string[]
  reasons: string[]
}

export const UNSORTED_KEY = 'unsorted'
export const UNSORTED_NAME = 'Unsorted'

export function proposeGroups(
  lines: readonly GroupingLine[],
  trades: readonly GroupingTrade[]
): ProposedGroup[] {
  const byId = new Map(trades.map((t) => [t.id, t]))
  const groups = new Map<string, ProposedGroup & { firstNo: number }>()
  for (const l of [...lines].sort((a, b) => a.no - b.no)) {
    const trade = l.tradeId ? byId.get(l.tradeId) : undefined
    const key = trade ? `trade:${trade.id}` : UNSORTED_KEY
    let g = groups.get(key)
    if (!g) {
      g = {
        key,
        name: trade?.name ?? UNSORTED_NAME,
        tradeId: trade?.id ?? null,
        lineIds: [],
        reasons: [],
        firstNo: l.no,
      }
      groups.set(key, g)
    }
    g.lineIds.push(l.id)
  }
  return [...groups.values()]
    .sort((a, b) => {
      if (a.key === UNSORTED_KEY) return 1
      if (b.key === UNSORTED_KEY) return -1
      return a.firstNo - b.firstNo
    })
    .map(({ firstNo: _f, ...g }) => ({
      ...g,
      reasons:
        g.key === UNSORTED_KEY
          ? [`${g.lineIds.length} line${g.lineIds.length === 1 ? '' : 's'} with no known trade`]
          : [`${g.lineIds.length} line${g.lineIds.length === 1 ? '' : 's'} in ${g.name}`],
    }))
}

export interface EditableGroup {
  id: string
  lineIds: string[]
  /** The group's RFQ ref and when it was reserved (older wins a tie). */
  ref: string | null
  refReservedAt: number | null
}

export class GroupingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GroupingError'
  }
}

/** Move one line to another group. Returns the groups with the line moved; an emptied group stays (empty). */
export function moveLine<G extends EditableGroup>(
  groups: readonly G[],
  lineId: string,
  toId: string
): G[] {
  const from = groups.find((g) => g.lineIds.includes(lineId))
  if (!from) throw new GroupingError('That line is not in any group.')
  if (!groups.some((g) => g.id === toId)) throw new GroupingError('That group is no longer here.')
  if (from.id === toId) return groups.map((g) => ({ ...g }))
  return groups.map((g) =>
    g.id === from.id
      ? { ...g, lineIds: g.lineIds.filter((id) => id !== lineId) }
      : g.id === toId
        ? { ...g, lineIds: [...g.lineIds, lineId] }
        : { ...g }
  )
}

/** The lines that leave a group to start a new one. At least one line must leave and at least one stay. */
export function splitGroup(
  group: EditableGroup,
  lineIds: readonly string[]
): { stay: string[]; leave: string[] } {
  const leave = group.lineIds.filter((id) => lineIds.includes(id))
  if (leave.length === 0) throw new GroupingError('Choose the lines that go to the new group.')
  const stay = group.lineIds.filter((id) => !lineIds.includes(id))
  if (stay.length === 0) throw new GroupingError('Leave at least one line in the group.')
  return { stay, leave }
}

/** Which group survives a merge (keeps its ref) and which is absorbed. */
export function mergeGroups<G extends EditableGroup>(
  a: G,
  b: G
): { keep: G; absorb: G; lineIds: string[] } {
  if (a.id === b.id) throw new GroupingError('Choose two different groups.')
  const aWins =
    a.lineIds.length !== b.lineIds.length
      ? a.lineIds.length > b.lineIds.length
      : (a.refReservedAt ?? Number.MAX_SAFE_INTEGER) <= (b.refReservedAt ?? Number.MAX_SAFE_INTEGER)
  const [keep, absorb] = aWins ? [a, b] : [b, a]
  return { keep, absorb, lineIds: [...keep.lineIds, ...absorb.lineIds] }
}
