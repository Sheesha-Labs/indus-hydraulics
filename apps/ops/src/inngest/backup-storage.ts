import { opsDb } from '@indus/ops-db'
import { BACKUP_SOURCE_BUCKETS } from '../server/backup/plan'
import {
  copyPage,
  finishStorageRun,
  reconcileBucket,
  startStorageRun,
  tellOwnerStorageFailed,
} from '../server/backup/storage-copy'
import { databaseBusy } from '../server/privacy/retention'
import { defineOpsFunction } from './define'

/**
 * ops.backup.storage (S37-T04, ADR-32, §4.8): Sundays 03:00 GST, outside desk hours and every storefront deploy
 * window. For each Ops bucket except ops-backup and ops-evals, one step per listing page of 1,000: new objects (by
 * path and ETag) are copied server-side to ops-backup/<bucket>/<path> and entered in the ledger; then the bucket is
 * reconciled (missing marked, returned cleared, copies missing longer than the policy pruned). One backup_run row;
 * a failed copy or step tells the Owner (action_failed) and Sentry. Waits an hour while the pool is busy.
 */
export const BACKUP_STORAGE_REQUESTED = 'ops/backup.storage.requested' as const
const MAX_PAGES = 500

export const backupStorageJob = defineOpsFunction(
  {
    id: 'ops.backup.storage',
    lane: 'bulk',
    perKey: { key: '"backup-storage"', limit: 1 },
    retries: 2,
    pause: 'exempt',
  },
  [{ cron: 'TZ=Asia/Dubai 0 3 * * 0' }, { event: BACKUP_STORAGE_REQUESTED }],
  async ({ step }) => {
    if (await step.run('busy', () => databaseBusy(opsDb))) await step.sleep('wait-an-hour', '1h')
    const run = await step.run('start', () => startStorageRun())
    let objects = 0
    let bytes = 0
    let failed = 0
    const perBucket: Record<
      string,
      { listed: number; copied: number; marked: number; pruned: number }
    > = {}
    for (const bucket of BACKUP_SOURCE_BUCKETS) {
      let cursor: string | null = null
      let listed = 0
      let copiedHere = 0
      let complete = false
      for (let n = 0; n < MAX_PAGES; n += 1) {
        const page = await step.run(`copy-${bucket}-${n}`, () => copyPage(bucket, cursor))
        listed += page.listed
        copiedHere += page.copied
        objects += page.copied
        bytes += page.bytes
        failed += page.failed
        cursor = page.next
        if (!cursor) {
          complete = true
          break
        }
        await step.sleep(`gap-${bucket}-${n}`, '2s')
      }
      // Missing-object decisions only after a complete listing of the bucket.
      const r = complete
        ? await step.run(`reconcile-${bucket}`, () =>
            reconcileBucket(bucket, new Date(run.startedAt))
          )
        : { marked: 0, cleared: 0, pruned: 0 }
      if (!complete) failed += 1
      perBucket[bucket] = { listed, copied: copiedHere, marked: r.marked, pruned: r.pruned }
    }
    await step.run('finish', () =>
      finishStorageRun(run.runId, { objects, bytes, failed, detail: { buckets: perBucket } })
    )
    if (failed > 0) {
      await step.run('tell-owner', () => tellOwnerStorageFailed(run.runId, failed))
    }
    return { runId: run.runId, objects, bytes, failed }
  }
)
