import { scanSurface } from './match'
import type { AttachmentContent, Finding, IdentityTerm } from './types'

/**
 * Metadata scans (S12-T01a). A PDF's Title or Author, an Office file's custom property or a photo's EXIF can carry
 * a client's name where no reader looks. The server extracts the values (server/identity/extract-file-meta.ts);
 * these functions only scan them.
 */
export function scanPdfMeta(
  meta: NonNullable<AttachmentContent['pdfMeta']>,
  deny: readonly IdentityTerm[]
): Finding[] {
  const values = [meta.title, meta.author, meta.subject, meta.keywords, meta.creator, meta.producer]
  // XMP is XML: its element text and attribute values are what names things.
  if (meta.xmp)
    values.push(
      meta.xmp.replace(/<[^>]+>/g, ' '),
      ...[...meta.xmp.matchAll(/="([^"]*)"/g)].map((m) => m[1])
    )
  return scanSurface(values.filter(Boolean).join('\n'), deny, 'pdf_meta')
}

/** docProps/core.xml, app.xml and custom.xml values (Author, Company, Manager, custom properties). */
export function scanOfficeMeta(
  props: Record<string, string>,
  deny: readonly IdentityTerm[]
): Finding[] {
  return scanSurface(Object.values(props).join('\n'), deny, 'office_meta')
}

/** EXIF and IPTC text tags of an image (Artist, Copyright, ImageDescription, XPAuthor …). */
export function scanImageExif(
  tags: Record<string, string>,
  deny: readonly IdentityTerm[]
): Finding[] {
  return scanSurface(Object.values(tags).join('\n'), deny, 'image_exif')
}
