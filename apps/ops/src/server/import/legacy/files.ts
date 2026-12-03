import 'server-only'
import { createHash } from 'node:crypto'
import { opsDb } from '@indus/ops-db'
import { OPS_BUCKETS } from '../../storage/buckets'
import { getStorage } from '../../storage/storage'

/**
 * The old admin's quotation PDFs (S20-T02b, ADR-21). The only Ops code that reads a storefront storage path: the
 * bucket is read from the stored path ("<bucket>/<key>"), never written down here. Each PDF is copied once into
 * ops-documents under a content-addressed key and recorded as an immutable stored_file (source 'import'), so the
 * /q/legacy page can serve it later and the original is never touched.
 */
export const LEGACY_PDF_MAX_BYTES = 20 * 1024 * 1024

export function splitStoragePath(path: string): { bucket: string; key: string } | null {
  const clean = path.replace(/^\/+/, '')
  const i = clean.indexOf('/')
  if (i <= 0 || i === clean.length - 1) return null
  return { bucket: clean.slice(0, i), key: clean.slice(i + 1) }
}

export async function copyLegacyPdf(media: {
  id: string
  storagePath: string
  originalFilename: string
}): Promise<{ fileId: string } | { skipped: 'bad_path' | 'missing' | 'unsupported' }> {
  const where = splitStoragePath(media.storagePath)
  if (!where) return { skipped: 'bad_path' }
  const storage = getStorage()
  if (!storage.readSource) return { skipped: 'unsupported' }
  const bytes = await storage.readSource(where.bucket, where.key, LEGACY_PDF_MAX_BYTES)
  if (!bytes) return { skipped: 'missing' }
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const existing = await opsDb.storedFile.findFirst({
    where: { sha256, bucket: OPS_BUCKETS.documents },
    select: { id: true },
  })
  if (existing) return { fileId: existing.id }
  const key = `legacy/quotes/${sha256}.pdf`
  await storage.upload(OPS_BUCKETS.documents, key, bytes, 'application/pdf')
  const row = await opsDb.storedFile.create({
    data: {
      bucket: OPS_BUCKETS.documents,
      path: key,
      filename: media.originalFilename.slice(0, 200) || 'quotation.pdf',
      mimeType: 'application/pdf',
      sizeBytes: bytes.byteLength,
      sha256,
      source: 'import',
    },
    select: { id: true },
  })
  return { fileId: row.id }
}
