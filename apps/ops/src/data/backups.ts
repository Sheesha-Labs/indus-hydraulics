import 'server-only'
import { opsDb } from '@indus/ops-db'
import { getSetting } from '../server/settings/get'

/**
 * Settings › Data and privacy › Backups (S37-T04, board 217): the latest run of each kind in one query, and when
 * the next is due. The same read-out for the Owner and the Helper (nothing here is a secret: labels, sizes, dates).
 */
export type BackupKind = 'storage_weekly' | 'db_monthly' | 'restore_drill'
export type BackupLine = {
  kind: BackupKind
  at: string | null
  status: 'running' | 'succeeded' | 'failed' | null
  objects: number | null
  bytes: number | null
  location: string | null
  nextDue: string
}

const D = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' })
const DT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Dubai' })

/** The next Sunday 03:00 GST (Saturday 23:00 UTC) after `now`. */
export function nextSundayRun(now: Date): Date {
  const base = new Date(now)
  base.setUTCHours(23, 0, 0, 0)
  const ahead = (6 - base.getUTCDay() + 7) % 7
  const d = new Date(base.getTime() + ahead * 86_400_000)
  return d > now ? d : new Date(d.getTime() + 7 * 86_400_000)
}

export async function getBackupLines(now = new Date()): Promise<BackupLine[]> {
  const [rows, policy] = await Promise.all([
    opsDb.$queryRawUnsafe<
      Array<{ kind: BackupKind; startedAt: Date; status: BackupLine['status']; objects: number | null; bytes: bigint | null; location: string | null }>
    >(
      `SELECT DISTINCT ON (kind) kind, "startedAt", status, objects, bytes, location
         FROM ops.backup_run ORDER BY kind, "startedAt" DESC`
    ),
    getSetting('backup.policy'),
  ])
  const by = new Map(rows.map((r) => [r.kind, r]))
  const line = (kind: BackupKind, nextDue: string): BackupLine => {
    const r = by.get(kind)
    return {
      kind,
      at: r ? (kind === 'storage_weekly' ? DT : D).format(r.startedAt) : null,
      status: r?.status ?? null,
      objects: r?.objects ?? null,
      bytes: r?.bytes != null ? Number(r.bytes) : null,
      location: r?.location ?? null,
      nextDue,
    }
  }
  const firstOfNext = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  const drill = by.get('restore_drill')
  const drillNext = drill ? new Date(drill.startedAt.getTime() + policy.restoreDrillIntervalDays * 86_400_000) : now
  return [
    line('storage_weekly', DT.format(nextSundayRun(now))),
    line('db_monthly', `first working day of ${new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'Asia/Dubai' }).format(firstOfNext)}`),
    line('restore_drill', drill ? D.format(drillNext) : 'now'),
  ]
}
