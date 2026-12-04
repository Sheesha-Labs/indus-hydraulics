import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { opsDb } from '@indus/ops-db'
import { raiseNotification } from '../notify/raise'
import { getSetting } from '../settings/get'
import {
  BACKUP_BUCKET,
  backupPath,
  ledgerKey,
  reconcileMissing,
  toCopy,
  type LedgerRow,
} from './plan'
import { backupStorage, type BackupStorage } from './storage-client'

/**
 * S37-T04 · the weekly storage copy's database side, one call per Inngest step (inngest/backup-storage.ts): start a
 * run, copy one listing page of one bucket, reconcile a bucket after its last page, finish the run. Ledger writes
 * go in transactions of at most 500 rows.
 */
export const LIST_PAGE = 1000
const TX_ROWS = 500

export async function startStorageRun(
  now = new Date()
): Promise<{ runId: string; startedAt: string }> {
  const r = await opsDb.backupRun.create({
    data: { kind: 'storage_weekly', status: 'running', startedAt: now },
    select: { id: true, startedAt: true },
  })
  return { runId: r.id, startedAt: r.startedAt.toISOString() }
}

export type PageResult = {
  next: string | null
  listed: number
  copied: number
  bytes: number
  failed: number
}

export async function copyPage(
  bucket: string,
  cursor: string | null,
  deps: { storage?: BackupStorage; now?: Date } = {}
): Promise<PageResult> {
  const storage = deps.storage ?? backupStorage()
  const now = deps.now ?? new Date()
  const page = await storage.listPage(bucket, cursor, LIST_PAGE)
  const paths = page.objects.map((o) => o.path)
  const known = paths.length
    ? await opsDb.backupObject.findMany({
        where: { bucket, path: { in: paths } },
        select: { path: true, etag: true },
      })
    : []
  const ledger = new Set(known.map((k) => ledgerKey(bucket, k.path, k.etag)))
  const fresh = toCopy(bucket, page.objects, ledger)
  const copied: typeof fresh = []
  let failed = 0
  for (const o of fresh) {
    try {
      await storage.copy(bucket, o.path, BACKUP_BUCKET, backupPath(bucket, o.path))
      copied.push(o)
    } catch {
      failed += 1
    }
  }
  // Seen: every listed object already in the ledger; new: the ones just copied.
  const seen = page.objects.filter((o) => ledger.has(ledgerKey(bucket, o.path, o.etag)))
  for (let i = 0; i < Math.max(seen.length, copied.length); i += TX_ROWS) {
    const s = seen.slice(i, i + TX_ROWS)
    const c = copied.slice(i, i + TX_ROWS)
    await opsDb.$transaction([
      ...(s.length
        ? [
            opsDb.backupObject.updateMany({
              where: { bucket, OR: s.map((o) => ({ path: o.path, etag: o.etag })) },
              data: { seenAt: now },
            }),
          ]
        : []),
      ...(c.length
        ? [
            opsDb.backupObject.createMany({
              data: c.map((o) => ({
                bucket,
                path: o.path,
                etag: o.etag,
                size: BigInt(o.size),
                copiedAt: now,
                seenAt: now,
              })),
              skipDuplicates: true,
            }),
          ]
        : []),
    ])
  }
  return {
    next: page.next,
    listed: page.objects.length,
    copied: copied.length,
    bytes: copied.reduce((n, o) => n + o.size, 0),
    failed,
  }
}

/** After a bucket's last page: mark missing, clear returned, prune expired copies (storage first, then the row). */
export async function reconcileBucket(
  bucket: string,
  runStartedAt: Date,
  deps: { storage?: BackupStorage; now?: Date } = {}
): Promise<{ marked: number; cleared: number; pruned: number }> {
  const storage = deps.storage ?? backupStorage()
  const now = deps.now ?? new Date()
  const { deletedObjectRetentionDays } = await getSetting('backup.policy')
  const rows: LedgerRow[] = await opsDb.backupObject.findMany({
    where: {
      bucket,
      OR: [{ seenAt: { lt: runStartedAt } }, { sourceMissingSince: { not: null } }],
    },
    select: { bucket: true, path: true, etag: true, seenAt: true, sourceMissingSince: true },
  })
  const plan = reconcileMissing(rows, runStartedAt, now, deletedObjectRetentionDays)
  const key = (r: LedgerRow) => ({ path: r.path, etag: r.etag })
  for (let i = 0; i < plan.mark.length; i += TX_ROWS)
    await opsDb.backupObject.updateMany({
      where: { bucket, OR: plan.mark.slice(i, i + TX_ROWS).map(key) },
      data: { sourceMissingSince: now },
    })
  for (let i = 0; i < plan.clear.length; i += TX_ROWS)
    await opsDb.backupObject.updateMany({
      where: { bucket, OR: plan.clear.slice(i, i + TX_ROWS).map(key) },
      data: { sourceMissingSince: null },
    })
  for (let i = 0; i < plan.prune.length; i += TX_ROWS) {
    const chunk = plan.prune.slice(i, i + TX_ROWS)
    await storage.remove(
      BACKUP_BUCKET,
      chunk.map((r) => backupPath(bucket, r.path))
    )
    await opsDb.backupObject.deleteMany({ where: { bucket, OR: chunk.map(key) } })
  }
  return { marked: plan.mark.length, cleared: plan.clear.length, pruned: plan.prune.length }
}

export async function finishStorageRun(
  runId: string,
  totals: { objects: number; bytes: number; failed: number; detail: Record<string, unknown> },
  now = new Date()
): Promise<void> {
  await opsDb.backupRun.update({
    where: { id: runId },
    data: {
      status: totals.failed > 0 ? 'failed' : 'succeeded',
      finishedAt: now,
      objects: totals.objects,
      bytes: BigInt(totals.bytes),
      detail: { ...totals.detail, failed: totals.failed },
    },
  })
}

/** A failed copy or an incomplete listing: the Owner is told (action_failed) and Sentry records it. */
export async function tellOwnerStorageFailed(runId: string, failed: number): Promise<void> {
  Sentry.captureMessage(`ops.backup.storage: ${failed} copies or listings failed`)
  await raiseNotification({
    event: 'action_failed',
    severity: 'warning',
    title: 'The weekly storage backup did not finish',
    body: `${failed} objects or listings failed. The run is recorded in Settings › Data and privacy.`,
    dedupeKey: `backup-storage:${runId}`,
    actionUrl: '/settings/privacy',
    audience: 'owners',
  })
}
