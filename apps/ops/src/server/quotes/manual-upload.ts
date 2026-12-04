import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { emitEvent } from '../../inngest/emit'
import { sniff, type SniffedKind } from '../intake/parse/index'
import { OPS_BUCKETS } from '../storage/buckets'
import { getStorage } from '../storage/storage'

/**
 * The manual path of board 147 (S15-T06, ADR-21): a quote handed over, or sent on WhatsApp, dropped on the Compare
 * tab for one supplier's RFQ. The browser PUTs the file to a signed URL (`manual/<enquiry>/<uuid>.<ext>`, never the
 * file's own name); Ops reads it back, checks the size (≤ 20 MB) and the magic bytes against the extension, hashes
 * it, records the stored file and asks ops.quote.capture, which opens the same 142 view. Pasted prices are stored
 * as a text source the same way.
 */
export const MANUAL_MAX_BYTES = 20 * 1024 * 1024

const ALLOWED: Record<string, SniffedKind[]> = {
  pdf: ['pdf'],
  xlsx: ['xlsx'],
  xls: ['xls'],
  csv: ['csv', 'text'],
  png: ['image'],
  jpg: ['image'],
  jpeg: ['image'],
  webp: ['image'],
}
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const NOT_ARRIVED = 'The upload did not arrive. Try again.'

const extOf = (name: string) => /\.([a-z0-9]{1,5})$/i.exec(name.trim())?.[1]?.toLowerCase() ?? ''

/** Why a file is refused before a URL is issued, or null. */
export function manualRefusal(f: { name: string; size: number }): string | null {
  if (!Number.isInteger(f.size) || f.size <= 0) return 'That file is empty.'
  if (f.size > MANUAL_MAX_BYTES) return 'Over 20 MB: send a smaller file or split it.'
  if (!ALLOWED[extOf(f.name)]) return 'Use PDF, Excel, CSV or a photo (PNG, JPEG).'
  if (!f.name.trim() || f.name.length > 200) return 'Rename the file and try again.'
  return null
}

async function recipientOf(recipientId: string) {
  const r = await opsDb.supplierRfqRecipient.findUnique({
    where: { id: recipientId },
    select: { id: true, rfq: { select: { enquiryId: true } } },
  })
  if (!r) throw new SafeError('That supplier is not on an RFQ of this enquiry.')
  return r
}

export async function createManualSlot(
  recipientId: string,
  file: { name: string; size: number }
): Promise<{ key: string; uploadUrl: string }> {
  const why = manualRefusal(file)
  if (why) throw new SafeError(why)
  const r = await recipientOf(recipientId)
  const key = `manual/${r.rfq.enquiryId}/${randomUUID()}.${extOf(file.name)}`
  const { url } = await getStorage().createSignedUploadUrl(OPS_BUCKETS.uploads, key)
  return { key, uploadUrl: url }
}

/** Reads the object back: size, magic bytes against the extension, sha256. Deletes it on a refusal. */
export async function verifyManualObject(
  enquiryId: string,
  key: string,
  filename: string
): Promise<{ mime: string; sizeBytes: number; sha256: string }> {
  return verifyEnquiryUpload('manual', enquiryId, key, filename, ALLOWED)
}

/**
 * S32: the same check for any `<prefix>/<enquiry>/<uuid>.<ext>` upload in ops-uploads (tender documents use
 * `tender/`), against the caller's extension → sniffed-kind table.
 */
export async function verifyEnquiryUpload(
  prefix: string,
  enquiryId: string,
  key: string,
  filename: string,
  allowedByExt: Readonly<Record<string, readonly SniffedKind[]>>
): Promise<{ mime: string; sizeBytes: number; sha256: string }> {
  if (!new RegExp(`^${prefix}/${enquiryId}/${UUID}\\.[a-z0-9]{1,5}$`).test(key))
    throw new SafeError(NOT_ARRIVED)
  const allowed = allowedByExt[extOf(key)]
  if (!allowed || extOf(key) !== extOf(filename)) throw new SafeError(NOT_ARRIVED)
  const storage = getStorage()
  const stream = await storage.openRead(OPS_BUCKETS.uploads, key)
  if (!stream) throw new SafeError(NOT_ARRIVED)
  const refuse = async (m: string): Promise<never> => {
    await storage.remove(OPS_BUCKETS.uploads, key)
    throw new SafeError(m)
  }
  const hash = createHash('sha256')
  const head: Uint8Array[] = []
  let size = 0
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value?.length) continue
      size += value.length
      if (size > MANUAL_MAX_BYTES) {
        await reader.cancel()
        return await refuse('That file is over 20 MB.')
      }
      hash.update(value)
      if (head.reduce((n, p) => n + p.length, 0) < 8_192) head.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (!size) return refuse('That file is empty.')
  const s = await sniff(new Uint8Array(Buffer.concat(head.map((p) => Buffer.from(p)))), filename)
  if (!allowed.includes(s.kind))
    return refuse(`${filename} is not what its name says (.${extOf(filename)}).`)
  return { mime: s.mime, sizeBytes: size, sha256: hash.digest('hex') }
}

async function recordAndCapture(
  recipientId: string,
  enquiryId: string,
  file: { key: string; filename: string; mime: string; sizeBytes: number; sha256: string },
  userId: string
): Promise<{ storedFileId: string }> {
  const row = await opsDb.storedFile.create({
    data: {
      bucket: OPS_BUCKETS.uploads,
      path: file.key,
      filename: file.filename.slice(0, 200),
      mimeType: file.mime,
      sizeBytes: file.sizeBytes,
      sha256: file.sha256,
      source: 'upload',
      uploadedById: userId,
    },
    select: { id: true },
  })
  await emitEvent({
    name: 'ops/quote.capture.requested',
    id: `quote-capture:manual:${row.id}`,
    data: {
      recipientId,
      storedFileId: row.id,
      key: `manual:${enquiryId}:${row.id}`,
      origin: 'manual',
    },
  })
  return { storedFileId: row.id }
}

export async function confirmManualUpload(input: {
  recipientId: string
  key: string
  filename: string
  userId: string
}): Promise<{ storedFileId: string }> {
  const r = await recipientOf(input.recipientId)
  const v = await verifyManualObject(r.rfq.enquiryId, input.key, input.filename)
  return recordAndCapture(
    input.recipientId,
    r.rfq.enquiryId,
    { key: input.key, filename: input.filename, ...v },
    input.userId
  )
}

/** "Paste prices": the text is stored as a source document and read like a body. */
export async function pasteManualPrices(input: {
  recipientId: string
  text: string
  userId: string
}): Promise<{ storedFileId: string }> {
  const text = input.text.trim()
  if (text.length < 5) throw new SafeError('Paste the prices as the supplier gave them.')
  if (text.length > 50_000) throw new SafeError('That is too long to paste; drop the file instead.')
  const r = await recipientOf(input.recipientId)
  const bytes = new TextEncoder().encode(text)
  const key = `manual/${r.rfq.enquiryId}/${randomUUID()}.txt`
  await getStorage().upload(OPS_BUCKETS.uploads, key, bytes, 'text/plain')
  return recordAndCapture(
    input.recipientId,
    r.rfq.enquiryId,
    {
      key,
      filename: 'Pasted prices.txt',
      mime: 'text/plain',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
    input.userId
  )
}
