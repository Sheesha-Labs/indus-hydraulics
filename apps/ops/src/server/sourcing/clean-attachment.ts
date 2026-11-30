import 'server-only'
import { runDeterministicCheck } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { PDFDocument } from 'pdf-lib'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor } from '../assistant/write-tracked'
import { sha256OfBytes } from '../documents/hash'
import { attachmentContentOf } from '../identity/extract-file-meta'
import { clientDenyTerms } from '../identity/facts'
import { readStoredBytes } from '../intake/parse'
import { OPS_BUCKETS } from '../storage/buckets'
import { getStorage } from '../storage/storage'

/**
 * The client's datasheet as an RFQ attachment (S12-T04, board 63 "Attachment … Renamed, client header blanked").
 *
 * S12 decision: Ops does not yet rasterise pages to blank a title block (that needs a PDF-to-image renderer the
 * app does not carry). So the cleaner is conservative: a datasheet is attached only when NOTHING that identifies the
 * client is found in its text layer, its PDF Info or its XMP — then it is copied page by page into a new PDF with
 * empty metadata and our name "<ref> datasheet (cleaned).pdf". A scan without a text layer, or any client detail
 * anywhere in the file, is Unsure and never attached ("This attachment could not be cleaned").
 */
export type CleanResult =
  { status: 'cleaned'; fileId: string; filename: string } | { status: 'unsure'; reasons: string[] }

export async function cleanClientDatasheet(input: {
  storedFileId: string
  enquiryId: string
  rfqId: string
  user: { id: string }
}): Promise<CleanResult> {
  const [file, rfq] = await Promise.all([
    opsDb.storedFile.findUniqueOrThrow({
      where: { id: input.storedFileId },
      select: { bucket: true, path: true, filename: true, mimeType: true, sha256: true },
    }),
    opsDb.supplierRfq.findUniqueOrThrow({ where: { id: input.rfqId }, select: { ref: true } }),
  ])
  if (file.mimeType !== 'application/pdf')
    return { status: 'unsure', reasons: ['Only a PDF datasheet can be cleaned.'] }
  const bytes = await readStoredBytes(file)
  if (!bytes) return { status: 'unsure', reasons: ['The file is no longer in storage.'] }
  const content = await attachmentContentOf(bytes, file)
  if (!content.text?.trim())
    return {
      status: 'unsure',
      reasons: ['This attachment could not be cleaned: it is a scan with no text to check.'],
    }
  const { terms } = await clientDenyTerms(input.enquiryId)
  const det = runDeterministicCheck({
    direction: 'to_supplier',
    deny: terms,
    surfaces: { attachments: [content] },
  })
  // The file's own name is replaced, so a hit only in the old name does not stop the clean copy.
  const hits = det.findings.filter((f) => f.where !== 'file_name')
  if (hits.length)
    return {
      status: 'unsure',
      reasons: [
        `This attachment could not be cleaned: it shows ${[...new Set(hits.map((h) => `“${h.term}”`))].slice(0, 3).join(', ')} (${[...new Set(hits.map((h) => h.where.replace('_', ' ')))].join(', ')}).`,
      ],
    }

  const src = await PDFDocument.load(bytes, { ignoreEncryption: false })
  const out = await PDFDocument.create({ updateMetadata: false })
  for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p)
  const filename = `${rfq.ref} datasheet (cleaned).pdf`
  out.setTitle(`${rfq.ref} datasheet`)
  out.setAuthor('')
  out.setSubject('')
  out.setKeywords([])
  out.setCreator('')
  out.setProducer('')
  const cleaned = await out.save()
  const sha256 = sha256OfBytes(cleaned)
  const key = `rfq/${rfq.ref}/datasheet-cleaned-${sha256.slice(0, 12)}.pdf`
  await getStorage().upload(OPS_BUCKETS.documents, key, cleaned, 'application/pdf')
  const fileId = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.user.id })
    const existing = await tx.storedFile.findFirst({
      where: { bucket: OPS_BUCKETS.documents, path: key },
      select: { id: true },
    })
    const row =
      existing ??
      (await tx.storedFile.create({
        data: {
          bucket: OPS_BUCKETS.documents,
          path: key,
          filename,
          mimeType: 'application/pdf',
          sizeBytes: cleaned.length,
          sha256,
          source: 'generated',
          uploadedById: input.user.id,
        },
        select: { id: true },
      }))
    await tx.supplierRfq.update({
      where: { id: input.rfqId },
      data: { cleanedDatasheetFileId: row.id, attachCleanedDatasheet: true },
    })
    return row.id
  }, TX_OPTIONS)
  return { status: 'cleaned', fileId, filename }
}
