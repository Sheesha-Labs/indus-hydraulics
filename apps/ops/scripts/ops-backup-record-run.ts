/**
 * S37-T04 · records one backup_run row from the backup scripts (monthly-dump.sh, restore-drill.sh), as the postgres
 * role in OPS_MIGRATION_URL. Prints nothing secret.
 *
 *   bun scripts/ops-backup-record-run.ts <db_monthly|restore_drill> <succeeded|failed> \
 *     --started <ISO> [--bytes N] [--sha256 H] [--location "<label>"] [--detail '<json>']
 */
import { PrismaClient } from '@indus/ops-db'

const [kind, status] = process.argv.slice(2)
const opt = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
if (!['db_monthly', 'restore_drill', 'storage_weekly'].includes(kind ?? ''))
  throw new Error('kind?')
if (!['succeeded', 'failed'].includes(status ?? '')) throw new Error('status?')
const url = process.env.OPS_MIGRATION_URL
if (!url) throw new Error('OPS_MIGRATION_URL is required')

const db = new PrismaClient({ datasourceUrl: url })
const bytes = opt('bytes')
const row = await db.backupRun.create({
  data: {
    kind: kind!,
    status: status!,
    startedAt: new Date(opt('started') ?? Date.now()),
    finishedAt: new Date(),
    ...(bytes ? { bytes: BigInt(bytes) } : {}),
    sha256: opt('sha256') ?? null,
    location: opt('location') ?? null,
    detail: JSON.parse(opt('detail') ?? '{}') as object,
  },
  select: { id: true },
})
console.log(`recorded backup_run ${kind} ${status} (${row.id})`)
await db.$disconnect()
