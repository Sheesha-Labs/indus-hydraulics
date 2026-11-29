import JSZip from 'jszip'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { attachmentContentOf, exifStrings, officeProps } from './extract-file-meta'

/** S12-T01b: what the identifier check reads from an attachment. Neutral invented values only. */
describe('attachment extraction for the identifier check', () => {
  it('reads PDF text and Info fields', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    doc.addPage([595, 842]).drawText('Ball valve datasheet', { x: 40, y: 800, size: 11, font })
    doc.setAuthor('Jordan Reyes')
    doc.setTitle('Valve spec')
    const bytes = await doc.save()
    const a = await attachmentContentOf(bytes, {
      filename: 'spec.pdf',
      mimeType: 'application/pdf',
      sha256: 'a'.repeat(64),
    })
    expect(a.text).toContain('Ball valve datasheet')
    expect(a.pdfMeta).toMatchObject({ author: 'Jordan Reyes', title: 'Valve spec' })
  })

  it('reads Office core, app and custom properties', async () => {
    const zip = new JSZip()
    zip.file(
      'docProps/core.xml',
      '<cp:coreProperties><dc:creator>Lena Varga</dc:creator></cp:coreProperties>'
    )
    zip.file('docProps/app.xml', '<Properties><Company>Sample Client LLC</Company></Properties>')
    zip.file(
      'docProps/custom.xml',
      '<Properties><property name="Project"><vt:lpwstr>Project Bluewater</vt:lpwstr></property></Properties>'
    )
    const props = await officeProps(await zip.generateAsync({ type: 'uint8array' }))
    expect(Object.values(props)).toEqual(
      expect.arrayContaining(['Lena Varga', 'Sample Client LLC', 'Project Bluewater', 'Project'])
    )
    expect(await officeProps(new Uint8Array([1, 2, 3]))).toEqual({})
  })

  it('pulls printable strings out of an EXIF block', () => {
    const block = new TextEncoder().encode('\u0000\u0001Artist\u0000Jordan Reyes\u0000')
    expect(Object.values(exifStrings(block))).toEqual(expect.arrayContaining(['Jordan Reyes']))
  })
})

describe('client site from the delivery point', () => {
  it('a generic UAE place names no client; a named site does', async () => {
    const { clientSite } = await import('./facts')
    expect(clientSite('Dubai, UAE')).toBeNull()
    expect(clientSite('Jebel Ali, Dubai')).toBeNull()
    expect(clientSite(null)).toBeNull()
    expect(clientSite('Example Refinery Site, Ruwais')).toBe('Example Refinery Site, Ruwais')
  })
})
