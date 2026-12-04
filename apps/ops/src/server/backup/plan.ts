import { OPS_BUCKETS } from '../storage/buckets'

/**
 * S37-T04 · the weekly storage copy and the restore drill, as pure decisions (no I/O): which objects to copy,
 * which ledger rows to mark missing or prune, and whether restored row counts match the dump's record.
 */

/** The buckets the weekly copy reads: everything Ops writes except the backup itself and the private eval set. */
export const BACKUP_SOURCE_BUCKETS = [
  OPS_BUCKETS.mail,
  OPS_BUCKETS.documents,
  OPS_BUCKETS.uploads,
  OPS_BUCKETS.company,
  OPS_BUCKETS.imports,
] as const
export const BACKUP_BUCKET = OPS_BUCKETS.backup

export interface SourceObject {
  path: string
  etag: string
  size: number
}

export interface LedgerRow {
  bucket: string
  path: string
  etag: string
  seenAt: Date
  sourceMissingSince: Date | null
}

export const ledgerKey = (bucket: string, path: string, etag: string): string =>
  `${bucket}\u0000${path}\u0000${etag}`

/** The copy of `<bucket>/<path>` inside ops-backup. */
export const backupPath = (bucket: string, path: string): string => `${bucket}/${path}`

/** Objects of one listing page not yet in the ledger with this exact ETag (a changed object is copied again). */
export function toCopy(
  bucket: string,
  page: readonly SourceObject[],
  ledger: ReadonlySet<string>
): SourceObject[] {
  return page.filter((o) => o.etag && !ledger.has(ledgerKey(bucket, o.path, o.etag)))
}

/**
 * After a bucket's complete listing (every page of a run that started at `runStartedAt`): a row the run did not
 * see is gone from the source and gets `sourceMissingSince` now; a row missing for longer than `retentionDays` is
 * pruned (its ops-backup copy deleted); a row seen again is cleared. An incomplete listing decides nothing.
 */
export function reconcileMissing(
  rows: readonly LedgerRow[],
  runStartedAt: Date,
  now: Date,
  retentionDays: number
): { mark: LedgerRow[]; clear: LedgerRow[]; prune: LedgerRow[] } {
  const cutoff = now.getTime() - retentionDays * 86_400_000
  const mark: LedgerRow[] = []
  const clear: LedgerRow[] = []
  const prune: LedgerRow[] = []
  for (const r of rows) {
    const seen = r.seenAt.getTime() >= runStartedAt.getTime()
    if (seen) {
      if (r.sourceMissingSince) clear.push(r)
    } else if (!r.sourceMissingSince) mark.push(r)
    else if (r.sourceMissingSince.getTime() < cutoff) prune.push(r)
  }
  return { mark, clear, prune }
}

export type CountCheck = { table: string; expected: number; actual: number | null; ok: boolean }

/** Restored row counts against the dump's record: every recorded table present and equal. */
export function compareCounts(
  expected: Readonly<Record<string, number>>,
  actual: Readonly<Record<string, number>>
): { ok: boolean; checks: CountCheck[] } {
  const checks = Object.entries(expected)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([table, n]) => {
      const got = table in actual ? actual[table]! : null
      return { table, expected: n, actual: got, ok: got === n }
    })
  return { ok: checks.length > 0 && checks.every((c) => c.ok), checks }
}

/** The month a dump reminder belongs to, and whether today is its first UAE working day. */
export function dumpReminderDue(todayKey: string, firstWorkingDayKey: string): boolean {
  return todayKey === firstWorkingDayKey
}

/** A restore drill is due when there has never been one, or the last is older than the interval. */
export function drillDue(lastDrillAt: Date | null, now: Date, intervalDays: number): boolean {
  if (!lastDrillAt) return true
  return now.getTime() - lastDrillAt.getTime() > intervalDays * 86_400_000
}
