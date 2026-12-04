import { describe, expect, it } from 'vitest'
import { OPS_BUCKETS } from '../storage/buckets'
import {
  BACKUP_SOURCE_BUCKETS,
  backupPath,
  compareCounts,
  drillDue,
  ledgerKey,
  reconcileMissing,
  toCopy,
} from './plan'

const NOW = new Date('2026-12-06T23:00:00Z')
const day = 86_400_000

describe('backup plan (S37-T04)', () => {
  it('reads every Ops bucket except the backup and the eval set', () => {
    expect(BACKUP_SOURCE_BUCKETS).not.toContain(OPS_BUCKETS.backup)
    expect(BACKUP_SOURCE_BUCKETS).not.toContain(OPS_BUCKETS.evals)
    expect(backupPath(OPS_BUCKETS.mail, 'a/b.eml')).toBe(`${OPS_BUCKETS.mail}/a/b.eml`)
  })

  it('copies only objects whose (path, etag) is not in the ledger; a changed object is copied again', () => {
    const ledger = new Set([
      ledgerKey(OPS_BUCKETS.mail, 'a', 'e1'),
      ledgerKey(OPS_BUCKETS.mail, 'b', 'e1'),
    ])
    const page = [
      { path: 'a', etag: 'e1', size: 1 },
      { path: 'b', etag: 'e2', size: 1 },
      { path: 'c', etag: 'e1', size: 1 },
      { path: 'd', etag: '', size: 1 },
    ]
    expect(toCopy(OPS_BUCKETS.mail, page, ledger).map((o) => o.path)).toEqual(['b', 'c'])
    // Idempotent: a rerun after copying finds nothing.
    for (const o of toCopy(OPS_BUCKETS.mail, page, ledger))
      ledger.add(ledgerKey(OPS_BUCKETS.mail, o.path, o.etag))
    expect(toCopy(OPS_BUCKETS.mail, page, ledger)).toEqual([])
  })

  it('marks a missing source, prunes after the retention, clears one that came back', () => {
    const start = new Date(NOW.getTime() - 3_600_000)
    const seen = NOW
    const old = new Date(NOW.getTime() - 7 * day)
    const row = (path: string, seenAt: Date, missing: Date | null) => ({
      bucket: OPS_BUCKETS.documents,
      path,
      etag: 'e',
      seenAt,
      sourceMissingSince: missing,
    })
    const rows = [
      row('kept', seen, null),
      row('gone-now', old, null),
      row('gone-10d', old, new Date(NOW.getTime() - 10 * day)),
      row('gone-36d', old, new Date(NOW.getTime() - 36 * day)),
      row('back', seen, new Date(NOW.getTime() - 3 * day)),
    ]
    const r = reconcileMissing(rows, start, NOW, 35)
    expect(r.mark.map((x) => x.path)).toEqual(['gone-now'])
    expect(r.prune.map((x) => x.path)).toEqual(['gone-36d'])
    expect(r.clear.map((x) => x.path)).toEqual(['back'])
  })

  it('compares restored counts with the dump record', () => {
    expect(compareCounts({ enquiry: 3, order: 1 }, { enquiry: 3, order: 1, extra: 9 }).ok).toBe(
      true
    )
    const bad = compareCounts({ enquiry: 3, order: 1 }, { enquiry: 2 })
    expect(bad.ok).toBe(false)
    expect(bad.checks).toEqual([
      { table: 'enquiry', expected: 3, actual: 2, ok: false },
      { table: 'order', expected: 1, actual: null, ok: false },
    ])
    expect(compareCounts({}, {}).ok).toBe(false)
  })

  it('a restore drill is due when there was none or the last is older than the interval', () => {
    expect(drillDue(null, NOW, 90)).toBe(true)
    expect(drillDue(new Date(NOW.getTime() - 89 * day), NOW, 90)).toBe(false)
    expect(drillDue(new Date(NOW.getTime() - 91 * day), NOW, 90)).toBe(true)
  })
})

describe('next weekly run (S37-T04)', () => {
  it('is the next Sunday 03:00 GST', async () => {
    const { nextSundayRun } = await import('../../data/backups')
    // Fri 4 Dec 2026 10:00 GST → Sun 6 Dec 03:00 GST = Sat 5 Dec 23:00 UTC.
    expect(nextSundayRun(new Date('2026-12-04T06:00:00Z')).toISOString()).toBe(
      '2026-12-05T23:00:00.000Z'
    )
    // Exactly at the run → the next week's.
    expect(nextSundayRun(new Date('2026-12-05T23:00:00Z')).toISOString()).toBe(
      '2026-12-12T23:00:00.000Z'
    )
  })
})
