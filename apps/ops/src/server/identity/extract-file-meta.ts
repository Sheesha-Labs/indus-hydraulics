import 'server-only'
import JSZip from 'jszip'
import { PDFDocument, PDFName, PDFRawStream, PDFStream } from 'pdf-lib'
import sharp from 'sharp'
import { parseBytes, readStoredBytes } from '../intake/parse'
import type { CheckAttachment } from './check'

/**
 * What the identifier check reads from an attachment (S12-T01b): its text and every metadata field a name can hide
 * in — PDF Info and XMP, Office core/app/custom properties, image EXIF text. ops-core scans; this only extracts.
 * A file that cannot be read still carries its name and hash, and its text is reported empty.
 */
const OFFICE_PARTS = ['docProps/core.xml', 'docProps/app.xml', 'docProps/custom.xml']
const MAX_TEXT = 200_000

async function pdfMeta(bytes: Uint8Array): Promise<CheckAttachment['pdfMeta']> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
    let xmp: string | undefined
    const ref = doc.catalog.get(PDFName.of('Metadata'))
    const stream = ref ? doc.context.lookup(ref) : null
    if (stream instanceof PDFRawStream) xmp = new TextDecoder().decode(stream.contents)
    else if (stream instanceof PDFStream) xmp = new TextDecoder().decode(stream.getContents())
    const keywords = doc.getKeywords()
    return {
      ...(doc.getTitle() ? { title: doc.getTitle()! } : {}),
      ...(doc.getAuthor() ? { author: doc.getAuthor()! } : {}),
      ...(doc.getSubject() ? { subject: doc.getSubject()! } : {}),
      ...(keywords ? { keywords } : {}),
      ...(doc.getCreator() ? { creator: doc.getCreator()! } : {}),
      ...(doc.getProducer() ? { producer: doc.getProducer()! } : {}),
      ...(xmp ? { xmp } : {}),
    }
  } catch {
    return {}
  }
}

/** Element text and attribute values of the docProps parts, keyed "<part>:<element>". */
export async function officeProps(bytes: Uint8Array): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  try {
    const zip = await JSZip.loadAsync(bytes)
    for (const part of OFFICE_PARTS) {
      const xml = await zip.file(part)?.async('string')
      if (!xml) continue
      for (const m of xml.matchAll(/<([\w:]+)(?:\s[^>]*)?>([^<]+)<\/\1>/g)) {
        const value = m[2]!.trim()
        if (value) out[`${part}:${m[1]}`] = value
      }
      for (const m of xml.matchAll(/\sname="([^"]+)"/g)) out[`${part}:name:${m[1]}`] = m[1]!
    }
  } catch {
    // not a zip: no Office properties
  }
  return out
}

/** Printable ASCII and UTF-16 runs from an EXIF block (Artist, Copyright, ImageDescription, XP tags). */
export function exifStrings(exif: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {}
  const ascii = new TextDecoder('latin1').decode(exif).match(/[\x20-\x7e]{4,}/g) ?? []
  const utf16 = new TextDecoder('utf-16le').decode(exif).match(/[\x20-\x7e]{4,}/g) ?? []
  ;[...ascii, ...utf16].forEach((s, i) => {
    out[`exif:${i}`] = s
  })
  return out
}

async function imageExif(bytes: Uint8Array): Promise<Record<string, string>> {
  try {
    const meta = await sharp(bytes).metadata()
    return meta.exif ? exifStrings(meta.exif) : {}
  } catch {
    return {}
  }
}

const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b
const isImage = (mime: string) => /^image\/(jpeg|png|webp|tiff|heic)/.test(mime)

/** The check's view of a file already in memory. */
export async function attachmentContentOf(
  bytes: Uint8Array,
  meta: { filename: string; mimeType: string; sha256: string }
): Promise<CheckAttachment> {
  const base: CheckAttachment = { fileName: meta.filename, sha256: meta.sha256 }
  if (isImage(meta.mimeType)) return { ...base, exif: await imageExif(bytes), text: '' }
  let text = ''
  try {
    const parsed = await parseBytes(bytes, meta.filename)
    if (parsed.kind === 'pdf') text = parsed.pages.map((p) => p.text).join('\n')
    else if (parsed.kind === 'sheet' || parsed.kind === 'docx' || parsed.kind === 'email')
      text = parsed.text
  } catch {
    text = ''
  }
  const out: CheckAttachment = { ...base, text: text.slice(0, MAX_TEXT) }
  if (isPdf(bytes)) out.pdfMeta = await pdfMeta(bytes)
  if (isZip(bytes)) out.officeMeta = await officeProps(bytes)
  return out
}

/** The check's view of a stored file (reads Storage; no table). */
export async function attachmentContentOfStored(file: {
  bucket: string
  path: string
  filename: string
  mimeType: string
  sha256: string
}): Promise<CheckAttachment> {
  const bytes = await readStoredBytes(file)
  if (!bytes) return { fileName: file.filename, sha256: file.sha256, text: '' }
  return attachmentContentOf(bytes, file)
}
