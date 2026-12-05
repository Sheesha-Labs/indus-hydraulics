import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { OPS_BUCKETS } from '../storage/buckets'
import { getStorage } from '../storage/storage'

/**
 * Dropped folders on board 116 (S20-T03). PDF, XLSX, XLS, DOCX and CSV (directory lists, 2026-12-05) only, 20 MB each, uploaded straight to
 * ops-imports under `<jobId>/<folder>/<uuid>.<ext>` with a signed URL; on finalise the bytes are read back, the magic
 * bytes must match the extension, and the file is recorded (stored_file, source 'upload'). A refused object is
 * deleted. The import's "Reading attachments" stage reads them.
 */
const MAX = 20 * 1024 * 1024
const EXT = ['pdf', 'xlsx', 'xls', 'docx', 'csv'] as const
type Ext = (typeof EXT)[number]
const MIME: Record<Ext, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  csv: 'text/csv',
}
const extOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? ''
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'files'

export function magicMatches(ext: Ext, head: Uint8Array): boolean {
  // CSV has no magic bytes: it must be text (no NUL byte in the first 4 KB) and valid UTF-8.
  if (ext === 'csv') {
    const start = head.slice(0, 4096)
    if (start.includes(0)) return false
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(
        start.slice(0, Math.max(0, start.length - 4))
      )
      return true
    } catch {
      return false
    }
  }
  const b = [...head.slice(0, 4)]
  if (ext === 'pdf') return b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46
  if (ext === 'xlsx' || ext === 'docx')
    return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04
  return b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0
}

export async function createImportUploadSlot(
  jobId: string,
  file: { name: string; size: number; folder?: string | null }
) {
  const ext = extOf(file.name)
  if (!(EXT as readonly string[]).includes(ext))
    throw new SafeError('Only PDF, Excel, CSV and Word files can be imported.')
  if (file.size > MAX) throw new SafeError('Files over 20 MB cannot be imported.')
  const job = await opsDb.importJob.findUnique({ where: { id: jobId }, select: { status: true } })
  if (job?.status !== 'draft') throw new SafeError('Files can be added before the import starts.')
  const key = `${jobId}/${slug(file.folder ?? 'files')}/${randomUUID()}.${ext}`
  const { url } = await getStorage().createSignedUploadUrl(OPS_BUCKETS.imports, key)
  return { key, uploadUrl: url }
}

export async function confirmImportUpload(input: {
  jobId: string
  key: string
  filename: string
  userId: string
}): Promise<{ fileId: string }> {
  const ext = extOf(input.key) as Ext
  if (
    !new RegExp(`^${input.jobId}/[a-z0-9-]{1,60}/[0-9a-f-]{36}\\.(pdf|xlsx|xls|docx|csv)$`).test(
      input.key
    ) ||
    extOf(input.filename) !== ext
  )
    throw new SafeError('The upload did not arrive. Try again.')
  const storage = getStorage()
  const stream = await storage.openRead(OPS_BUCKETS.imports, input.key)
  if (!stream) throw new SafeError('The upload did not arrive. Try again.')
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  if (bytes.byteLength > MAX || !magicMatches(ext, bytes)) {
    await storage.remove(OPS_BUCKETS.imports, input.key)
    throw new SafeError(`${input.filename} is not a readable ${ext.toUpperCase()} file.`)
  }
  const row = await opsDb.storedFile.create({
    data: {
      bucket: OPS_BUCKETS.imports,
      path: input.key,
      filename: input.filename.slice(0, 200),
      mimeType: MIME[ext],
      sizeBytes: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      source: 'upload',
      uploadedById: input.userId,
    },
    select: { id: true },
  })
  return { fileId: row.id }
}

/** "<folder> (<n> files) added" lines for board 116. */
export async function droppedFolders(
  jobId: string
): Promise<Array<{ folder: string; files: number }>> {
  const rows = await opsDb.storedFile.findMany({
    where: { bucket: OPS_BUCKETS.imports, path: { startsWith: `${jobId}/` } },
    select: { path: true },
  })
  const by = new Map<string, number>()
  for (const r of rows) {
    const f = r.path.split('/')[1] ?? 'files'
    by.set(f, (by.get(f) ?? 0) + 1)
  }
  return [...by].map(([folder, files]) => ({ folder, files }))
}
