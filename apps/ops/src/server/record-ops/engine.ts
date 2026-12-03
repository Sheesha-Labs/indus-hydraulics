import 'server-only'
import type { Prisma } from '@indus/ops-db'

/**
 * The snapshot engine behind link, move and merge (S31-T04). An operation is a list of row changes on a fixed
 * whitelist of tables and columns; applying one records each row's before and after values, and undo restores the
 * before values only where every changed column still holds what the operation wrote (otherwise it refuses and
 * says what changed). Identifiers come from the whitelist, never from input; values are bound and cast to the
 * column's type.
 */
type ColType = 'uuid' | 'text' | 'int' | 'timestamptz' | 'stage'

export const WRITABLE = {
  enquiry_line: { enquiryId: 'uuid', no: 'int', tradeGroupId: 'uuid' },
  mail_link: { enquiryId: 'uuid', subjectId: 'uuid' },
  document: { enquiryId: 'uuid' },
  task: { enquiryId: 'uuid' },
  client_question: { enquiryId: 'uuid' },
  supplier_rfq: { enquiryId: 'uuid' },
  supplier_quote: { enquiryId: 'uuid' },
  supplier_quote_line: { enquiryLineId: 'uuid' },
  trade_group: { enquiryId: 'uuid' },
  notification: { enquiryId: 'uuid' },
  enquiry: { stage: 'stage', closedAt: 'timestamptz', mergedIntoId: 'uuid', clientRef: 'text' },
} as const satisfies Record<string, Record<string, ColType>>

export type WritableTable = keyof typeof WRITABLE
type Value = string | number | null

export interface RowChange {
  table: WritableTable
  id: string
  set: Record<string, Value>
}

export interface SnapshotEntry {
  table: WritableTable
  id: string
  before: Record<string, Value>
  after: Record<string, Value>
}

const CAST: Record<ColType, string> = {
  uuid: '::uuid',
  text: '::text',
  int: '::int',
  timestamptz: '::timestamptz',
  stage: '::ops."EnquiryStage"',
}

function columnsOf(table: WritableTable, set: Record<string, Value>): Array<[string, ColType]> {
  const allowed = WRITABLE[table] as Record<string, ColType>
  return Object.keys(set).map((c) => {
    const t = allowed[c]
    if (!t) throw new Error(`record-ops: ${table}.${c} is not writable`)
    return [c, t]
  })
}

/** Normalised for comparison: timestamps as epoch ms, numbers as numbers, the rest as strings. */
function norm(v: unknown, t: ColType): string | null {
  if (v === null || v === undefined) return null
  if (t === 'timestamptz') return String(new Date(v as string).getTime())
  if (t === 'int') return String(Number(v))
  return String(v)
}

async function readRow(
  tx: Prisma.TransactionClient,
  table: WritableTable,
  id: string,
  lock: boolean
): Promise<Record<string, unknown> | null> {
  const rows = await tx.$queryRawUnsafe<Array<{ row: Record<string, unknown> }>>(
    `SELECT to_jsonb(t) AS row FROM ops."${table}" t WHERE t.id = $1::uuid${lock ? ' FOR UPDATE' : ''}`,
    id
  )
  return rows[0]?.row ?? null
}

async function writeRow(
  tx: Prisma.TransactionClient,
  table: WritableTable,
  id: string,
  set: Record<string, Value>
): Promise<void> {
  const cols = columnsOf(table, set)
  if (cols.length === 0) return
  const assigns = cols.map(([c, t], i) => `"${c}" = $${i + 2}${CAST[t]}`).join(', ')
  await tx.$executeRawUnsafe(
    `UPDATE ops."${table}" SET ${assigns} WHERE id = $1::uuid`,
    id,
    ...cols.map(([c]) => set[c] ?? null)
  )
}

/** Apply the changes in order; returns the snapshot to store. */
export async function applyChanges(
  tx: Prisma.TransactionClient,
  changes: readonly RowChange[]
): Promise<SnapshotEntry[]> {
  const out: SnapshotEntry[] = []
  for (const ch of changes) {
    const row = await readRow(tx, ch.table, ch.id, true)
    if (!row) throw new Error(`record-ops: ${ch.table} ${ch.id} is gone`)
    const before: Record<string, Value> = {}
    for (const [c] of columnsOf(ch.table, ch.set)) before[c] = (row[c] ?? null) as Value
    await writeRow(tx, ch.table, ch.id, ch.set)
    out.push({ table: ch.table, id: ch.id, before, after: ch.set })
  }
  return out
}

export class UndoConflict extends Error {
  constructor(readonly changed: string[]) {
    super('Something changed since; reverse it by hand.')
  }
}

/**
 * Restore every snapshot row, last change first. Refuses (UndoConflict, listing the rows) when any changed
 * column no longer holds what the operation wrote.
 */
export async function undoChanges(
  tx: Prisma.TransactionClient,
  snapshot: readonly SnapshotEntry[]
): Promise<void> {
  const changed: string[] = []
  const rows = new Map<string, Record<string, unknown> | null>()
  for (const e of snapshot) {
    const key = `${e.table}:${e.id}`
    if (!rows.has(key)) rows.set(key, await readRow(tx, e.table, e.id, true))
  }
  // Only the last write to a row's column counts as "what the operation wrote".
  const lastAfter = new Map<string, Record<string, Value>>()
  for (const e of snapshot)
    lastAfter.set(`${e.table}:${e.id}`, {
      ...(lastAfter.get(`${e.table}:${e.id}`) ?? {}),
      ...e.after,
    })
  for (const [key, after] of lastAfter) {
    const [table] = key.split(':') as [WritableTable]
    const row = rows.get(key)
    if (!row) {
      changed.push(`${key} was deleted`)
      continue
    }
    for (const [c, t] of columnsOf(table, after))
      if (norm(row[c], t) !== norm(after[c], t))
        changed.push(`${table}.${c} on ${key.split(':')[1]}`)
  }
  if (changed.length) throw new UndoConflict(changed)
  for (const e of [...snapshot].reverse()) await writeRow(tx, e.table, e.id, e.before)
}
