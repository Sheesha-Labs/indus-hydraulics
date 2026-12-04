import { afterAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { unzipSync, strFromU8 } from 'fflate'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Export everything (S34-T04) with storage in memory: one CSV per record type with no secret column, a ZIP part
 * plus manifest stored as files, the link token stored hashed with an expiry; the download page accepts the token
 * and refuses a wrong or expired one; only one export runs at a time.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({ emitEvent: async () => true }))

const objects = new Map<string, Uint8Array>()
const { setStorageForTests } = await import('../storage/storage')
setStorageForTests({
  kind: 'local',
  createSignedUploadUrl: async () => ({ url: '' }),
  createSignedUrl: async () => null,
  openRead: async (b, k) => {
    const v = objects.get(`${b}/${k}`)
    return v ? (new Response(v as BodyInit).body as ReadableStream<Uint8Array>) : null
  },
  remove: async (b, k) => {
    objects.delete(`${b}/${k}`)
  },
  upload: async (b, k, bytes) => {
    const existed = objects.has(`${b}/${k}`)
    if (!existed) objects.set(`${b}/${k}`, bytes)
    return { existed }
  },
})
const { startExport, markRunning, exportEntity, assembleExport, finishExport } =
  await import('./run')
const { EXPORT_ENTITIES } = await import('./entities')
const { getExportDownload } = await import('../../data/export-download')

describe.skipIf(!DB_URL)('export everything · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let id = ''

  afterAll(async () => {
    if (id) {
      const x = await su.dataExport.findUnique({
        where: { id },
        select: { partFileIds: true, manifestFileId: true },
      })
      await su.storedFile.deleteMany({
        where: {
          id: { in: [...(x?.partFileIds ?? []), ...(x?.manifestFileId ? [x.manifestFileId] : [])] },
        },
      })
      await su.dataExport.delete({ where: { id } })
    }
    setStorageForTests(null)
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('writes CSVs, a ZIP and manifest, and a hashed link', async () => {
    await su.dataExport.updateMany({
      where: { status: { in: ['queued', 'running'] } },
      data: { status: 'failed' },
    })
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      orderBy: { createdAt: 'asc' },
    })
    id = (await startExport(owner.id)).exportId
    await expect(startExport(owner.id)).rejects.toThrow(/already running/)
    await markRunning(id)
    const picked = EXPORT_ENTITIES.filter((e) => ['companies', 'mail_threads'].includes(e.key))
    const parts = []
    for (const e of picked) parts.push(await exportEntity(id, e))
    expect(parts.map((p) => p.key)).toEqual(['companies', 'mail_threads'])
    const csv = strFromU8(objects.get(`ops-backup/exports/${id}/csv/mail_threads.csv`)!)
    expect(csv.replace(/^﻿/, '').split('\r\n')[0]).toBe(
      'id,subject,lastMessageAt,enquiryId,gmailLink'
    )
    const packed = await assembleExport(id, parts, new Date('2026-12-04T10:00:00Z'))
    expect(packed.partFileIds).toHaveLength(1)
    const zipFile = await opsDb.storedFile.findUniqueOrThrow({
      where: { id: packed.partFileIds[0]! },
    })
    expect(zipFile.filename).toBe('indus-operations-export-2026-12-04-part-01.zip')
    const zip = unzipSync(objects.get(`ops-backup/${zipFile.path}`)!)
    expect(Object.keys(zip).sort()).toEqual(['csv/companies.csv', 'csv/mail_threads.csv'])
    const link = await finishExport(
      id,
      { ...packed, counts: { companies: parts[0]!.rows } },
      new Date()
    )
    const row = await opsDb.dataExport.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('done')
    expect(row.linkTokenHash).not.toBe(link.token)
    const ok = await getExportDownload(id, link.token)
    expect(ok.state).toBe('ok')
    if (ok.state === 'ok') expect(ok.parts[0]!.sha256).toBe(zipFile.sha256)
    expect((await getExportDownload(id, 'x'.repeat(32))).state).toBe('not_found')
    expect(
      (await getExportDownload(id, link.token, new Date(Date.now() + 48 * 3_600_000))).state
    ).toBe('expired')
  })
})
