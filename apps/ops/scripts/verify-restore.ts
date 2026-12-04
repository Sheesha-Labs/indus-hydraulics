/**
 * S37-T04 · the restore drill's checks (run by scripts/ops-backup/restore-drill.sh):
 *   1. row counts of the key tables in the restored database against the dump's backup_run record;
 *   2. one row read from each key table through the generated client (the schema and the client agree);
 *   3. three random stored files: their copy in ops-backup hashed and compared with stored_file.sha256;
 * then a backup_run 'restore_drill' row and a drill_run 'restore' row in production (OPS_MIGRATION_URL).
 *
 *   OPS_RESTORED_URL=… OPS_MIGRATION_URL=… bun --conditions=react-server scripts/verify-restore.ts --dump ops-YYYYMMDD.dump.age --started <ISO>
 */
import { createHash } from 'node:crypto'
import { PrismaClient } from '@indus/ops-db'
import { compareCounts } from '../src/server/backup/plan'
import { BACKUP_BUCKET, backupPath } from '../src/server/backup/plan'
import { getStorage } from '../src/server/storage/storage'

const opt = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const dump = opt('dump') ?? ''
const started = new Date(opt('started') ?? Date.now())
const restored = new PrismaClient({ datasourceUrl: process.env.OPS_RESTORED_URL })
const prod = new PrismaClient({ datasourceUrl: process.env.OPS_MIGRATION_URL })

const record = await prod.backupRun.findFirst({
  where: { kind: 'db_monthly', location: { endsWith: dump } },
  orderBy: { startedAt: 'desc' },
  select: { detail: true },
})
const expected = ((record?.detail as { counts?: Record<string, number> } | null)?.counts ??
  {}) as Record<string, number>
const actual: Record<string, number> = {}
for (const t of Object.keys(expected)) {
  const [r] = await restored.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM ops."${t}"`
  )
  actual[t] = r?.n ?? -1
}
const counts = compareCounts(expected, actual)

const reads: Record<string, boolean> = {}
for (const [name, read] of Object.entries({
  enquiry: () => restored.enquiry.findFirst({ select: { id: true } }),
  quotation: () => restored.quotation.findFirst({ select: { id: true } }),
  order: () => restored.order.findFirst({ select: { id: true } }),
  company: () => restored.company.findFirst({ select: { id: true } }),
  mail_thread: () => restored.mailThread.findFirst({ select: { id: true } }),
})) {
  try {
    await read()
    reads[name] = true
  } catch {
    reads[name] = false
  }
}

const files = await restored.$queryRawUnsafe<
  Array<{ bucket: string; path: string; sha256: string }>
>(
  `SELECT bucket, path, sha256 FROM ops.stored_file WHERE sha256 IS NOT NULL AND "purgedAt" IS NULL ORDER BY random() LIMIT 3`
)
const objects: Array<{ ok: boolean }> = []
for (const f of files) {
  const stream = await getStorage().openRead(BACKUP_BUCKET as never, backupPath(f.bucket, f.path))
  if (!stream) {
    objects.push({ ok: false })
    continue
  }
  const h = createHash('sha256')
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) h.update(chunk)
  objects.push({ ok: h.digest('hex') === f.sha256 })
}

const ok =
  counts.ok &&
  Object.values(reads).every(Boolean) &&
  objects.length > 0 &&
  objects.every((o) => o.ok)
const detail = { dump, counts: counts.checks, reads, objects: objects.map((o) => o.ok) }
await prod.backupRun.create({
  data: {
    kind: 'restore_drill',
    status: ok ? 'succeeded' : 'failed',
    startedAt: started,
    finishedAt: new Date(),
    location: dump,
    detail,
  },
})
await prod.drillRun.create({
  data: {
    drill: 'restore',
    environment: 'local',
    startedAt: started,
    finishedAt: new Date(),
    outcome: ok ? 'passed' : 'failed',
    observations: [{ at: new Date().toISOString(), what: JSON.stringify(detail).slice(0, 900) }],
    timeToRecoverSec: Math.round((Date.now() - started.getTime()) / 1000),
  },
})
console.log(
  `restore drill ${ok ? 'PASSED' : 'FAILED'}: counts ${counts.ok}, reads ${JSON.stringify(reads)}, objects ${objects.map((o) => o.ok).join(',')}`
)
await restored.$disconnect()
await prod.$disconnect()
process.exit(ok ? 0 : 1)
