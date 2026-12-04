import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { toCsv, type CsvColumn } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { zipSync, strToU8 } from 'fflate'
import { SafeError } from '../../lib/safe-message'
import { emitEvent } from '../../inngest/emit'
import { sendSystemEmail } from '../mail/system-email'
import { raiseNotification } from '../notify/raise'
import { getSetting } from '../settings/get'
import { OPS_BUCKETS } from '../storage/buckets'
import { getStorage } from '../storage/storage'
import { EXPORT_ENTITIES, EXPORT_PAGE_ROWS, type ExportEntity } from './entities'

/**
 * Export everything (S34-T04, board 217). Started by the Owner; one runs at a time (partial unique index). The job
 * writes one CSV per record type (pages of 500 rows), packs them with a manifest into ZIP parts of at most 1 GB in
 * ops-backup, stores a random link token hashed with its expiry, and emails the Owner the link (signed in, 24 hours
 * by default). Nothing secret goes in: entities.ts lists every column.
 */
export const EXPORT_REQUESTED = 'ops/export.requested' as const
const BUCKET = OPS_BUCKETS.backup
const PART_MAX_BYTES = 1024 * 1024 * 1024
const prefix = (id: string) => `exports/${id}`
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex')

export async function startExport(userId: string): Promise<{ exportId: string }> {
  let id: string
  try {
    id = (await opsDb.dataExport.create({ data: { requestedById: userId }, select: { id: true } }))
      .id
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
      throw new SafeError('An export is already running. You will get an email when it is ready.')
    throw e
  }
  const ok = await emitEvent({ name: EXPORT_REQUESTED, id: `export:${id}`, data: { exportId: id } })
  if (!ok) {
    await opsDb.dataExport.update({
      where: { id },
      data: { status: 'failed', error: 'Could not be queued' },
    })
    throw new SafeError('The export could not be started; try again.')
  }
  return { exportId: id }
}

export async function markRunning(exportId: string): Promise<void> {
  await opsDb.dataExport.update({
    where: { id: exportId },
    data: { status: 'running', startedAt: new Date() },
  })
}

export interface EntityPart {
  key: string
  path: string
  rows: number
  bytes: number
  sha256: string
}

/** One record type to CSV in ops-backup, read in pages of 500 rows by id. */
export async function exportEntity(exportId: string, e: ExportEntity): Promise<EntityPart> {
  const cols = e.columns.map((c) => `t."${c}"`).join(', ')
  const extra = (e.computed ?? []).map((c) => `, (${c.sql}) AS "${c.header}"`).join('')
  const rows: Record<string, unknown>[] = []
  let after: string | null = null
  for (;;) {
    const page: Record<string, unknown>[] = await opsDb.$queryRawUnsafe(
      `SELECT ${cols}${extra} FROM ops."${e.table}" t WHERE ($1::uuid IS NULL OR t.id > $1::uuid) ORDER BY t.id LIMIT ${EXPORT_PAGE_ROWS}`,
      after
    )
    rows.push(...page)
    if (page.length < EXPORT_PAGE_ROWS) break
    after = String(page[page.length - 1]!.id)
  }
  const headers = [...e.columns, ...(e.computed ?? []).map((c) => c.header)]
  const columns: CsvColumn<Record<string, unknown>>[] = headers.map((h) => ({
    key: h,
    header: h,
    value: (r) => {
      const v = r[h]
      if (v === null || v === undefined) return null
      if (
        v instanceof Date ||
        typeof v === 'number' ||
        typeof v === 'boolean' ||
        typeof v === 'string'
      )
        return v
      if (typeof v === 'bigint') return Number(v)
      return typeof v === 'object' && 'toFixed' in (v as object) ? String(v) : JSON.stringify(v)
    },
  }))
  const csv = strToU8(toCsv(columns, rows))
  const path = `${prefix(exportId)}/csv/${e.key}.csv`
  await getStorage().upload(BUCKET, path, csv, 'text/csv; charset=utf-8')
  return { key: e.key, path, rows: rows.length, bytes: csv.byteLength, sha256: sha(csv) }
}

async function readAll(path: string): Promise<Uint8Array> {
  const stream = await getStorage().openRead(BUCKET, path)
  if (!stream) throw new Error(`export: ${path} is missing`)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Pack the CSVs and the manifest into ZIP parts of at most 1 GB; each part and the manifest become stored files. */
export async function assembleExport(
  exportId: string,
  parts: readonly EntityPart[],
  now = new Date()
): Promise<{ partFileIds: string[]; manifestFileId: string; sizeBytes: number }> {
  const date = now.toISOString().slice(0, 10)
  const groups: EntityPart[][] = [[]]
  let size = 0
  for (const p of parts) {
    if (size + p.bytes > PART_MAX_BYTES && groups[groups.length - 1]!.length) {
      groups.push([])
      size = 0
    }
    groups[groups.length - 1]!.push(p)
    size += p.bytes
  }
  const partFileIds: string[] = []
  const list: Array<{ name: string; sha256: string; bytes: number }> = []
  let total = 0
  for (const [i, g] of groups.entries()) {
    const files: Record<string, Uint8Array> = {}
    for (const p of g) files[`csv/${p.key}.csv`] = await readAll(p.path)
    const zip = zipSync(files, { level: 6 })
    const name = `indus-operations-export-${date}-part-${String(i + 1).padStart(2, '0')}.zip`
    const path = `${prefix(exportId)}/${name}`
    await getStorage().upload(BUCKET, path, zip, 'application/zip')
    const hash = sha(zip)
    const f = await opsDb.storedFile.create({
      data: {
        bucket: BUCKET,
        path,
        filename: name,
        mimeType: 'application/zip',
        sizeBytes: zip.byteLength,
        sha256: hash,
        source: 'generated',
      },
      select: { id: true },
    })
    partFileIds.push(f.id)
    list.push({ name, sha256: hash, bytes: zip.byteLength })
    total += zip.byteLength
  }
  const manifest = strToU8(
    JSON.stringify(
      {
        exportId,
        createdAt: now.toISOString(),
        entities: parts.map((p) => ({ key: p.key, rows: p.rows, sha256: p.sha256 })),
        parts: list,
      },
      null,
      2
    )
  )
  const mPath = `${prefix(exportId)}/manifest.json`
  await getStorage().upload(BUCKET, mPath, manifest, 'application/json')
  const m = await opsDb.storedFile.create({
    data: {
      bucket: BUCKET,
      path: mPath,
      filename: 'manifest.json',
      mimeType: 'application/json',
      sizeBytes: manifest.byteLength,
      sha256: sha(manifest),
      source: 'generated',
    },
    select: { id: true },
  })
  return { partFileIds, manifestFileId: m.id, sizeBytes: total }
}

/** Done: a random link token stored hashed with its expiry; the plain token is returned once, for the email. */
export async function finishExport(
  exportId: string,
  out: {
    partFileIds: string[]
    manifestFileId: string
    sizeBytes: number
    counts: Record<string, number>
  },
  now = new Date()
): Promise<{ token: string; expiresAt: string }> {
  const hours = (await getSetting('export.link_hours')).hours
  const token = randomBytes(24).toString('base64url')
  const expiresAt = new Date(now.getTime() + hours * 3_600_000)
  await opsDb.dataExport.update({
    where: { id: exportId },
    data: {
      status: 'done',
      finishedAt: now,
      partFileIds: out.partFileIds,
      manifestFileId: out.manifestFileId,
      sizeBytes: BigInt(out.sizeBytes),
      counts: out.counts as Prisma.InputJsonValue,
      linkTokenHash: sha(token),
      linkExpiresAt: expiresAt,
    },
  })
  return { token, expiresAt: expiresAt.toISOString() }
}

const mb = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

/** Email the person who asked (system sender) and raise an in-app notification. */
export async function announceExport(
  exportId: string,
  token: string,
  baseUrl: string
): Promise<void> {
  const x = await opsDb.dataExport.findUniqueOrThrow({
    where: { id: exportId },
    select: { requestedById: true, partFileIds: true, sizeBytes: true },
  })
  const user = await opsDb.user.findUniqueOrThrow({
    where: { id: x.requestedById },
    select: { email: true },
  })
  const hours = (await getSetting('export.link_hours')).hours
  const link = `${baseUrl.replace(/\/$/, '')}/settings/privacy/exports/${exportId}?t=${token}`
  const parts = x.partFileIds.length
  const text = `Your Indus Operations export is ready: ${parts} part${parts === 1 ? '' : 's'}, ${mb(Number(x.sizeBytes ?? 0))}. The link works for ${hours} hours and needs you to be signed in.\n\n${link}`
  await sendSystemEmail({
    kind: 'other',
    to: user.email,
    subject: 'Your Indus Operations export is ready',
    text,
    html: `<p>Your Indus Operations export is ready: ${parts} part${parts === 1 ? '' : 's'}, ${mb(Number(x.sizeBytes ?? 0))}. The link works for ${hours} hours and needs you to be signed in.</p><p><a href="${link}">Open the export</a></p>`,
    idempotencyKey: `export-ready:${exportId}`,
    redactions: [token],
  })
  await raiseNotification({
    event: 'other',
    title: 'Your export is ready',
    body: `${parts} part${parts === 1 ? '' : 's'}, ${mb(Number(x.sizeBytes ?? 0))}. The link in your email works for ${hours} hours.`,
    dedupeKey: `export:${exportId}`,
    audience: [x.requestedById],
  })
}

/** Failure: a safe message, the partial objects removed, the Owner told. */
export async function failExport(exportId: string, paths: readonly string[]): Promise<void> {
  for (const p of paths)
    await getStorage()
      .remove(BUCKET, p)
      .catch(() => undefined)
  const x = await opsDb.dataExport.update({
    where: { id: exportId },
    data: {
      status: 'failed',
      finishedAt: new Date(),
      error: 'The export stopped before it finished. Start it again.',
    },
    select: { requestedById: true },
  })
  await raiseNotification({
    event: 'other',
    severity: 'warning',
    title: 'The export did not finish',
    body: 'Start it again from Settings › Data and privacy.',
    dedupeKey: `export-failed:${exportId}`,
    audience: [x.requestedById],
  })
}
