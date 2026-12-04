import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { mayOpenFile } from '../server/documents/access'

/**
 * The enquiry's Files tab (T2, S11 wiring): every file on the enquiry, newest first. Three sources, one query each:
 * attachments of mail linked to the enquiry (the client's and the suppliers'), files uploaded through intake, and
 * the documents Ops issued (the latest version of each). Opening goes through /api/files/<id>, which checks the
 * person again; a file the person may not open (internal cost documents without margins) is left out here too.
 */
export interface EnquiryFileRow {
  key: string
  fileId: string | null
  filename: string
  source: 'mail_in' | 'mail_out' | 'upload' | 'issued'
  detail: string | null
  sizeBytes: number | null
  at: Date
}

const LIMIT = 200
const words = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

export async function enquiryFiles(
  enquiryRef: string,
  user: Pick<OpsUser, 'role' | 'canSeeMargins'>
): Promise<EnquiryFileRow[] | null> {
  const e = await opsDb.enquiry.findUnique({ where: { ref: enquiryRef }, select: { id: true } })
  if (!e) return null
  const [attachments, uploads, documents] = await Promise.all([
    opsDb.mailAttachment.findMany({
      where: { message: { links: { some: { enquiryId: e.id } } } },
      orderBy: { message: { sentAt: 'desc' } },
      take: LIMIT,
      select: {
        id: true,
        filename: true,
        sizeBytes: true,
        fileId: true,
        message: { select: { direction: true, sentAt: true, fromName: true, fromAddress: true } },
      },
    }),
    opsDb.intakeFile.findMany({
      where: { batch: { enquiryId: e.id } },
      orderBy: { createdAt: 'desc' },
      take: LIMIT,
      select: { id: true, filename: true, sizeBytes: true, storedFileId: true, createdAt: true },
    }),
    opsDb.document.findMany({
      where: { enquiryId: e.id, status: { not: 'void' } },
      orderBy: { createdAt: 'desc' },
      take: LIMIT,
      select: {
        id: true,
        kind: true,
        number: true,
        createdAt: true,
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
          select: { version: true, fileId: true, file: { select: { filename: true, sizeBytes: true } } },
        },
      },
    }),
  ])
  const rows: EnquiryFileRow[] = [
    ...attachments.map((a) => ({
      key: `a:${a.id}`,
      fileId: a.fileId,
      filename: a.filename,
      source: a.message.direction === 'inbound' ? ('mail_in' as const) : ('mail_out' as const),
      detail:
        a.message.direction === 'inbound'
          ? `From ${a.message.fromName ?? a.message.fromAddress}`
          : 'Sent by us',
      sizeBytes: a.sizeBytes,
      at: a.message.sentAt,
    })),
    ...uploads.map((u) => ({
      key: `u:${u.id}`,
      fileId: u.storedFileId,
      filename: u.filename,
      source: 'upload' as const,
      detail: 'Uploaded',
      sizeBytes: u.sizeBytes,
      at: u.createdAt,
    })),
    ...documents
      .filter((d) => mayOpenFile(user, [d.kind]))
      .flatMap((d) => {
        const v = d.versions[0]
        if (!v?.fileId || !v.file) return []
        return [
          {
            key: `d:${d.id}`,
            fileId: v.fileId,
            filename: v.file.filename,
            source: 'issued' as const,
            detail: [words(d.kind), d.number, v.version > 1 ? `v${v.version}` : null]
              .filter(Boolean)
              .join(' · '),
            sizeBytes: v.file.sizeBytes,
            at: d.createdAt,
          },
        ]
      }),
  ]
  return rows.sort((a, b) => b.at.getTime() - a.at.getTime())
}
