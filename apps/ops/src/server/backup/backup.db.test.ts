import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import { OPS_BUCKETS } from '../storage/buckets'
import type { SourceObject } from './plan'
import type { BackupStorage } from './storage-client'

/**
 * S37-T04 on the local database with a fake storage client: the weekly copy copies only new (path, ETag) objects,
 * a rerun copies nothing, listing pages are followed, a source object that disappears is marked and then pruned
 * after the retention, a failed copy is counted; the run row records it; Settings reads the latest run per kind;
 * the reminders put one task per period. Skips without a local DB.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => undefined }))

const BUCKET = `backup-test-${Date.now().toString(36)}`
const day = 86_400_000

function fakeStorage(objects: Map<string, SourceObject[]>, opts: { failPath?: string } = {}) {
  const copies: string[] = []
  const removed: string[] = []
  const s: BackupStorage = {
    async listPage(bucket, cursor, limit) {
      const all = objects.get(bucket) ?? []
      const from = cursor ? Number(cursor) : 0
      const page = all.slice(from, from + Math.min(limit, 2))
      return { objects: page, next: from + 2 < all.length ? String(from + 2) : null }
    },
    async copy(fromBucket, fromPath, toBucket, toPath) {
      if (fromPath === opts.failPath) throw new Error('boom')
      copies.push(`${toBucket}/${toPath}`)
      return 'copied'
    },
    async remove(bucket, paths) {
      removed.push(...paths.map((p) => `${bucket}/${p}`))
    },
  }
  return { s, copies, removed }
}

describe.skipIf(!DB_URL)('backups · local database', () => {
  let copy: typeof import('./storage-copy')
  let reminders: typeof import('./reminders')
  const runIds: string[] = []

  beforeAll(async () => {
    copy = await import('./storage-copy')
    reminders = await import('./reminders')
  })

  afterAll(async () => {
    // backup_run is append-and-update for ops_app; the superuser removes the test rows.
    const su = new PrismaClient({
      datasourceUrl: 'postgresql://postgres:postgres@localhost:54329/ops_s04',
    })
    await su.backupObject.deleteMany({ where: { bucket: BUCKET } })
    await su.backupRun.deleteMany({ where: { id: { in: runIds } } })
    await su.task.deleteMany({ where: { sourceKey: { startsWith: 'backup:' } } })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  async function fullRun(storage: BackupStorage, now: Date) {
    const run = await copy.startStorageRun(now)
    runIds.push(run.runId)
    let cursor: string | null = null
    let copied = 0
    let failed = 0
    let pages = 0
    do {
      const p = await copy.copyPage(BUCKET, cursor, { storage, now })
      copied += p.copied
      failed += p.failed
      cursor = p.next
      pages += 1
    } while (cursor)
    const r = await copy.reconcileBucket(BUCKET, new Date(run.startedAt), { storage, now })
    await copy.finishStorageRun(run.runId, { objects: copied, bytes: 0, failed, detail: {} }, now)
    return { copied, failed, pages, ...r, runId: run.runId }
  }

  it('copies new objects only, follows pages, and a rerun copies nothing', async () => {
    const objects = new Map([
      [BUCKET, [1, 2, 3, 4, 5].map((n) => ({ path: `f/${n}.pdf`, etag: `e${n}`, size: 10 }))],
    ])
    const f = fakeStorage(objects)
    const t0 = new Date()
    const first = await fullRun(f.s, t0)
    expect(first).toMatchObject({ copied: 5, failed: 0, pages: 3, marked: 0, pruned: 0 })
    expect(f.copies).toContain(`${OPS_BUCKETS.backup}/${BUCKET}/f/1.pdf`)
    const second = await fullRun(f.s, new Date(t0.getTime() + 1000))
    expect(second).toMatchObject({ copied: 0, failed: 0 })
    const row = await opsDb.backupRun.findUniqueOrThrow({ where: { id: first.runId } })
    expect(row).toMatchObject({ kind: 'storage_weekly', status: 'succeeded', objects: 5 })
  })

  it('a missing source is marked, then pruned after the retention; a failed copy fails the run', async () => {
    const objects = new Map([
      [BUCKET, [1, 2, 3, 4].map((n) => ({ path: `f/${n}.pdf`, etag: `e${n}`, size: 10 }))],
    ])
    const t1 = new Date(Date.now() + 2000)
    const gone = await fullRun(fakeStorage(objects).s, t1)
    expect(gone.marked).toBe(1)
    const marked = await opsDb.backupObject.findFirstOrThrow({
      where: { bucket: BUCKET, path: 'f/5.pdf' },
    })
    expect(marked.sourceMissingSince).not.toBeNull()

    const later = new Date(t1.getTime() + 36 * day)
    const f = fakeStorage(objects)
    const pruned = await fullRun(f.s, later)
    expect(pruned.pruned).toBe(1)
    expect(f.removed).toEqual([`${OPS_BUCKETS.backup}/${BUCKET}/f/5.pdf`])
    expect(await opsDb.backupObject.count({ where: { bucket: BUCKET, path: 'f/5.pdf' } })).toBe(0)

    objects.get(BUCKET)!.push({ path: 'f/new.pdf', etag: 'n1', size: 3 })
    const failing = await fullRun(
      fakeStorage(objects, { failPath: 'f/new.pdf' }).s,
      new Date(later.getTime() + 1000)
    )
    expect(failing.failed).toBe(1)
    const row = await opsDb.backupRun.findUniqueOrThrow({ where: { id: failing.runId } })
    expect(row.status).toBe('failed')
  })

  it('Settings reads the latest run of each kind', async () => {
    const { getBackupLines } = await import('../../data/backups')
    const lines = await getBackupLines()
    expect(lines.map((l) => l.kind)).toEqual(['storage_weekly', 'db_monthly', 'restore_drill'])
    expect(lines[0]!.status).not.toBeNull()
  })

  it('reminders: one drill task per period, none twice', async () => {
    const now = new Date()
    await reminders.runBackupReminders(now)
    await reminders.runBackupReminders(now)
    const drill = await opsDb.task.findMany({
      where: { sourceKey: { startsWith: 'backup:drill:' } },
    })
    expect(drill.length).toBe(1)
    expect(drill[0]!.title).toBe('Quarterly restore drill')
  })
})
