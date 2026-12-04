import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { opsDb } from '@indus/ops-db'

/**
 * The export download page (S34-T04): the link token is checked against its stored hash and expiry; an expired
 * export is marked so. Returns the parts with size and SHA-256, or why there are none.
 */
export type ExportDownload =
  | { state: 'ok'; createdAt: string; parts: Array<{ fileId: string; name: string; bytes: number; sha256: string }>; expiresAt: string }
  | { state: 'expired' }
  | { state: 'not_found' }

const hash = (t: string) => createHash('sha256').update(t).digest()

export async function getExportDownload(id: string, token: string, now = new Date()): Promise<ExportDownload> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { state: 'not_found' }
  const x = await opsDb.dataExport.findUnique({
    where: { id },
    select: { status: true, linkTokenHash: true, linkExpiresAt: true, partFileIds: true, createdAt: true },
  })
  if (!x?.linkTokenHash) return { state: 'not_found' }
  const stored = Buffer.from(x.linkTokenHash, 'hex')
  const given = hash(token)
  if (stored.length !== given.length || !timingSafeEqual(stored, given)) return { state: 'not_found' }
  if (x.status === 'expired' || !x.linkExpiresAt || x.linkExpiresAt <= now) {
    if (x.status !== 'expired') await opsDb.dataExport.update({ where: { id }, data: { status: 'expired' } })
    return { state: 'expired' }
  }
  const files = await opsDb.storedFile.findMany({
    where: { id: { in: x.partFileIds }, purgedAt: null },
    select: { id: true, filename: true, sizeBytes: true, sha256: true },
    orderBy: { filename: 'asc' },
  })
  return {
    state: 'ok',
    createdAt: x.createdAt.toISOString(),
    expiresAt: x.linkExpiresAt.toISOString(),
    parts: files.map((f) => ({ fileId: f.id, name: f.filename, bytes: f.sizeBytes, sha256: f.sha256 })),
  }
}
