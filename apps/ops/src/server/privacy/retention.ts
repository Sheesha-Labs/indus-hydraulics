import 'server-only'
import type { PrismaClient, Prisma } from '@indus/ops-db'
import { settingSubjectId } from '../settings/subject-id'
import { OPS_BUCKETS, isOpsBucket } from '../storage/buckets'
import { getStorage } from '../storage/storage'
import { EXPORT_ENTITIES } from '../export/entities'

/**
 * The weekly retention purge (S34-T06, §5.5), run ONLY on the ops_maint client. Past the cutoff (retention.years
 * back, Dubai calendar) a message keeps its subject, headers, Gmail ids, classification and links; its body, raw
 * .eml and HTML copy and its attachments' files go (files are removed from Storage and marked purged, so a
 * document that pointed at one shows "File removed after retention · Open in Gmail"). Generated documents,
 * extracted records and Gmail itself are never touched. Batches of 500 rows per transaction. In dry run nothing
 * changes and the receipt carries the would-purge counts.
 */
export const RETENTION_PURGE_REQUESTED = 'ops/retention.purge.requested' as const
export const BATCH = 500
export type PurgeMode = 'dry_run' | 'live'

export interface PurgeCounts {
  messages: number
  files: number
  bytes: number
  documentTexts: number
  exports: number
}

/** The cutoff instant: midnight in Dubai, `years` calendar years before today. */
export function retentionCutoff(now: Date, years: number): Date {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(now)
  const [y, m, day] = d.split('-').map(Number) as [number, number, number]
  return new Date(
    `${String(y - years).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}T00:00:00+04:00`
  )
}

type Tx = Prisma.TransactionClient
/**
 * Every purge transaction runs as ops_maint: on the maint connection it already is; a connection that may become
 * ops_maint (the tests' owner connection) switches to it, so the grants are what is tested. A local database
 * without the role falls back to ops_app (purgeClient), which holds the same rights there.
 */
async function asMaint<T>(db: PrismaClient, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    const [r] = await tx.$queryRawUnsafe<Array<{ me: string; can: boolean }>>(
      `SELECT current_user::text AS me, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ops_maint')
              AND pg_has_role(current_user, 'ops_maint', 'MEMBER') AS can`
    )
    if (r && r.me !== 'ops_maint' && r.can) await tx.$executeRawUnsafe('SET LOCAL ROLE ops_maint')
    return fn(tx)
  })
}

/** Busy database: more than `limit` ops_app connections. The job waits an hour. */
export async function databaseBusy(db: PrismaClient, limit = 10): Promise<boolean> {
  const [r] = await db.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'ops_app'`
  )
  return (r?.n ?? 0) > limit
}

/** What a run would remove, without changing anything. */
export async function wouldPurge(db: PrismaClient, cutoff: Date, now: Date): Promise<PurgeCounts> {
  return asMaint(db, async (tx) => {
    const [r] = await tx.$queryRawUnsafe<
      Array<{ messages: number; files: number; bytes: number; texts: number; exports: number }>
    >(
      `WITH old AS (
         SELECT id, "bodyHtmlFileId", "rawEmlFileId" FROM ops.mail_message
          WHERE "sentAt" < $1 AND "bodyPurgedAt" IS NULL
       ), files AS (
         SELECT f.id, f."sizeBytes" FROM ops.stored_file f
          WHERE f."purgedAt" IS NULL
            AND (f.id IN (SELECT "bodyHtmlFileId" FROM old) OR f.id IN (SELECT "rawEmlFileId" FROM old)
                 OR f.id IN (SELECT a."fileId" FROM ops.mail_attachment a JOIN ops.mail_message m ON m.id = a."messageId"
                              WHERE m."sentAt" < $1))
            AND NOT EXISTS (SELECT 1 FROM ops.document_version v WHERE v."fileId" = f.id)
       )
       SELECT (SELECT count(*)::int FROM old) AS messages,
              (SELECT count(*)::int FROM files) AS files,
              (SELECT coalesce(sum("sizeBytes"), 0)::float FROM files) AS bytes,
              (SELECT count(*)::int FROM ops.document_text t WHERE t."fileId" IN (SELECT id FROM files)) AS texts,
              (SELECT count(*)::int FROM ops.data_export x WHERE x.status = 'done' AND x."linkExpiresAt" < $2) AS exports`,
      cutoff,
      new Date(now.getTime() - 7 * 86_400_000)
    )
    return {
      messages: r?.messages ?? 0,
      files: r?.files ?? 0,
      bytes: r?.bytes ?? 0,
      documentTexts: r?.texts ?? 0,
      exports: r?.exports ?? 0,
    }
  })
}

async function purgeFiles(
  tx: Tx,
  ids: readonly string[]
): Promise<{ files: number; bytes: number; texts: number }> {
  if (!ids.length) return { files: 0, bytes: 0, texts: 0 }
  const rows = await tx.$queryRawUnsafe<
    Array<{ id: string; bucket: string; path: string; sizeBytes: number }>
  >(
    `SELECT f.id, f.bucket, f.path, f."sizeBytes" FROM ops.stored_file f
      WHERE f.id = ANY($1::uuid[]) AND f."purgedAt" IS NULL
        AND NOT EXISTS (SELECT 1 FROM ops.document_version v WHERE v."fileId" = f.id)`,
    [...ids]
  )
  for (const f of rows) if (isOpsBucket(f.bucket)) await getStorage().remove(f.bucket, f.path)
  const keep = rows.map((r) => r.id)
  const texts = keep.length
    ? await tx.$executeRawUnsafe(
        `DELETE FROM ops.document_text WHERE "fileId" = ANY($1::uuid[])`,
        keep
      )
    : 0
  if (keep.length)
    await tx.$executeRawUnsafe(
      `UPDATE ops.stored_file SET "purgedAt" = now() WHERE id = ANY($1::uuid[])`,
      keep
    )
  return { files: keep.length, bytes: rows.reduce((s, r) => s + Number(r.sizeBytes), 0), texts }
}

/** One live batch of up to 500 messages and their files. Returns how many messages it took. */
export async function purgeMessageBatch(db: PrismaClient, cutoff: Date): Promise<PurgeCounts> {
  return asMaint(db, async (tx) => {
    const picked = await tx.$queryRawUnsafe<
      Array<{ id: string; html: string | null; eml: string | null }>
    >(
      `SELECT id, "bodyHtmlFileId" AS html, "rawEmlFileId" AS eml FROM ops.mail_message
        WHERE "sentAt" < $1 AND "bodyPurgedAt" IS NULL ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`,
      cutoff
    )
    if (!picked.length) return { messages: 0, files: 0, bytes: 0, documentTexts: 0, exports: 0 }
    const ids = picked.map((p) => p.id)
    const att = await tx.$queryRawUnsafe<Array<{ fileId: string }>>(
      `SELECT "fileId" FROM ops.mail_attachment WHERE "messageId" = ANY($1::uuid[]) AND "fileId" IS NOT NULL`,
      ids
    )
    await tx.$executeRawUnsafe(
      `UPDATE ops.mail_message SET "bodyText" = NULL, "bodyHtmlFileId" = NULL, "rawEmlFileId" = NULL, "bodyPurgedAt" = now()
        WHERE id = ANY($1::uuid[])`,
      ids
    )
    const fileIds = [...picked.flatMap((p) => [p.html, p.eml]), ...att.map((a) => a.fileId)].filter(
      (x): x is string => !!x
    )
    const f = await purgeFiles(tx, fileIds)
    return {
      messages: picked.length,
      files: f.files,
      bytes: f.bytes,
      documentTexts: f.texts,
      exports: 0,
    }
  })
}

/** Exports whose link expired more than 7 days ago: objects removed, files purged, status expired. */
export async function purgeOldExports(db: PrismaClient, now: Date): Promise<number> {
  return asMaint(db, async (tx) => {
    const old = await tx.$queryRawUnsafe<Array<{ id: string; files: string[] }>>(
      `SELECT id, array_remove("partFileIds" || "manifestFileId", NULL)::text[] AS files FROM ops.data_export
        WHERE status = 'done' AND "linkExpiresAt" < $1 LIMIT ${BATCH}`,
      new Date(now.getTime() - 7 * 86_400_000)
    )
    for (const x of old) {
      for (const e of EXPORT_ENTITIES)
        await getStorage()
          .remove(OPS_BUCKETS.backup, `exports/${x.id}/csv/${e.key}.csv`)
          .catch(() => undefined)
      await purgeFiles(tx, x.files)
      await tx.$executeRawUnsafe(
        `UPDATE ops.data_export SET status = 'expired' WHERE id = $1::uuid`,
        x.id
      )
    }
    return old.length
  })
}

/** The run's receipt: counts only, never content. */
export async function writePurgeReceipt(
  db: PrismaClient,
  r: { mode: PurgeMode; cutoff: Date; counts: PurgeCounts; durationMs: number }
): Promise<void> {
  const verb = r.mode === 'live' ? 'Purged' : 'Would purge'
  const note = `${verb} ${r.counts.messages} message bodies, ${r.counts.files} files${r.counts.exports ? `, ${r.counts.exports} old exports` : ''}`
  await asMaint(db, (tx) =>
    tx.$executeRawUnsafe(
      `INSERT INTO ops.activity_event (id, at, "actorKind", "subjectType", "subjectId", kind, field, after, note)
       VALUES (gen_random_uuid(), now(), 'system', 'settings', $1::uuid, 'retention_purge', 'retention', $2::jsonb, $3)`,
      settingSubjectId('retention'),
      JSON.stringify({
        ...r.counts,
        mode: r.mode,
        cutoff: r.cutoff.toISOString(),
        durationMs: r.durationMs,
      }),
      note
    )
  )
}
