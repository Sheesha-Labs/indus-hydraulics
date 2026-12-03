import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import type { WebsiteSubmission } from '@indus/intake'
import { getSetting } from '../settings/get'
import { getStorage } from '../storage/storage'
import { addExpandedFile, pasteIntakeText } from './upload'

/**
 * A website RFQ's message and files → its intake batch (S19-T03, ADR-21, C19). Runs after the processing
 * transaction commits, as its own Inngest step; every part is idempotent, so a retried step adds nothing twice.
 *
 *   message   stored as a text file (kind paste) and read by #5 like a pasted email
 *   files     copied from the website's private bucket (only a bucket named in Settings › Intake; never a
 *             hard-coded storefront name) into ops-uploads at website/<submission>/<uuid>.<ext>; the visitor's
 *             file name is kept only on the stored_file row. A file that cannot be read, is over the upload cap
 *             or is not what its name says is added to the submission's refused list, which the pane and the
 *             acknowledgement report.
 */
export interface CopyOutcome {
  queued: number
  refused: Array<{ filename: string; size: number; why: string }>
}

export async function fillWebsiteBatch(i: {
  batchId: string
  submissionId: string
  message: string | null
  attachments: WebsiteSubmission['attachments']
}): Promise<CopyOutcome> {
  const existing = await opsDb.intakeFile.findMany({
    where: { batchId: i.batchId },
    select: { filename: true, sizeBytes: true, kind: true },
  })
  const has = (filename: string, size?: number) =>
    existing.some((f) => f.filename === filename && (size === undefined || f.sizeBytes === size))
  let queued = 0
  const refused: CopyOutcome['refused'] = []

  if (i.message?.trim() && !existing.some((f) => f.kind === 'paste')) {
    await pasteIntakeText({
      batchId: i.batchId,
      text: i.message,
      userId: null,
      filename: 'Website form message',
    })
    queued++
  }

  const maxMb = (await getSetting('intake')).maxUploadMb
  const storage = getStorage()
  for (const f of i.attachments) {
    if (has(f.filename.slice(0, 200), f.size)) continue
    const bytes = storage.readSource
      ? await storage.readSource(f.bucket, f.path, maxMb * 1024 * 1024)
      : null
    if (!bytes) {
      refused.push({
        filename: f.filename,
        size: f.size,
        why: 'could not be read from the website',
      })
      continue
    }
    const out = await addExpandedFile({
      batchId: i.batchId,
      name: f.filename,
      bytes,
      userId: null,
      keyPrefix: `website/${i.submissionId}`,
      allowZip: true,
    })
    if ('refused' in out) refused.push({ filename: f.filename, size: f.size, why: out.refused })
    else queued++
  }

  if (refused.length) {
    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: i.submissionId },
      select: { attachmentsRefused: true },
    })
    const before = Array.isArray(sub.attachmentsRefused)
      ? (sub.attachmentsRefused as CopyOutcome['refused'])
      : []
    const merged = [
      ...before,
      ...refused.filter((r) => !before.some((b) => b.filename === r.filename)),
    ]
    await opsDb.websiteSubmission.update({
      where: { id: i.submissionId },
      data: { attachmentsRefused: merged as unknown as Prisma.InputJsonValue },
    })
  }
  return { queued, refused }
}
