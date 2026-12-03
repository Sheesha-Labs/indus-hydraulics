import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { allIndusQ, importConfidence } from '@indus/ops-core'
import { OPS_BUCKETS } from '../../storage/buckets'
import { parseBytes, readStoredBytes } from '../../intake/parse'
import { upsertCandidate } from '../candidates'
import type { StagePageInput, StagePageResult } from '../types'
import type { StagePart } from './compose'

/**
 * Dropped folders of old quotation PDFs and trackers (S20-T02b, board 116 Dropzone). Files uploaded for the job sit
 * in ops-imports under `<jobId>/…` (PDF, XLSX, XLS, DOCX, 20 MB each). Each is parsed with the S08 parsers, which
 * have no side effects: a file naming an INDUS/Q becomes a quotation candidate and numbering evidence; any other
 * file an enquiry candidate for review. 20 files a step.
 */
const FILES_PAGE = 20
const json = (v: unknown) => v as Prisma.InputJsonValue

function textOf(doc: Awaited<ReturnType<typeof parseBytes>>): string {
  switch (doc.kind) {
    case 'pdf':
      return doc.pages.map((p) => p.text).join('\n')
    case 'sheet':
    case 'docx':
    case 'email':
      return doc.text
    default:
      return ''
  }
}

export async function uploadedFilesPage(input: StagePageInput): Promise<StagePageResult> {
  const c = (input.cursor as { after: string | null } | null) ?? { after: null }
  const files = await opsDb.storedFile.findMany({
    where: {
      bucket: OPS_BUCKETS.imports,
      path: { startsWith: `${input.job.id}/` },
      ...(c.after ? { id: { gt: c.after } } : {}),
    },
    orderBy: { id: 'asc' },
    take: FILES_PAGE,
    select: { id: true, bucket: true, path: true, filename: true, createdAt: true },
  })
  let quotations = 0
  let unreadable = 0
  for (const f of files) {
    const bytes = await readStoredBytes(f)
    const text = bytes
      ? textOf(await parseBytes(bytes, f.filename).catch(() => ({ kind: 'other' }) as never))
      : ''
    if (!text.trim()) {
      unreadable += 1
      continue
    }
    const numbers = allIndusQ(`${f.filename}\n${text.slice(0, 20_000)}`)
    const folder = f.path.split('/').slice(1, -1).join('/') || null
    if (numbers.length) {
      const first = numbers[0]!
      await opsDb.externalNumberObservation.createMany({
        data: numbers.map((n) => ({
          sequenceKey: 'quotation',
          formatted: n.canonical,
          value: BigInt(n.value),
          source: 'history_import' as const,
          sourceRef: `upload:${f.id}`,
        })),
        skipDuplicates: true,
      })
      await upsertCandidate({
        jobId: input.job.id,
        entity: 'quotation',
        sourceSystem: 'uploaded_files',
        sourceKey: `upload:${f.id}`,
        payload: json({
          number: first.canonical,
          revision: first.revision ?? 1,
          date: null,
          currency: null,
          total: null,
          status: 'sent',
          enquiryKey: null,
          lines: [],
          documentFileId: f.id,
          filename: f.filename,
          folder,
        }),
        evidence: json({ sources: ['file'], filename: f.filename }),
        confidence: importConfidence({ sourcesAgree: 1 }),
      })
      quotations += 1
    } else {
      await upsertCandidate({
        jobId: input.job.id,
        entity: 'enquiry',
        sourceSystem: 'uploaded_files',
        sourceKey: `upload:${f.id}`,
        payload: json({
          title: f.filename,
          clientRef: null,
          date: null,
          companyKey: null,
          indusQ: [],
          lines: [],
          status: 'open',
          poSeen: false,
          documentFileId: f.id,
          folder,
        }),
        evidence: json({ sources: ['file'], filename: f.filename }),
        confidence: 'unsure',
      })
    }
  }
  const next = files.length === FILES_PAGE ? files.at(-1)!.id : null
  return {
    done: input.stage.done + files.length,
    total: null,
    cursor: { after: next },
    finished: next === null,
    counters: { filesRead: files.length, fileQuotations: quotations, filesUnreadable: unreadable },
  }
}

export const UPLOADED_PART: StagePart = {
  name: 'dropped folders',
  sources: ['uploaded_files'],
  run: uploadedFilesPage,
}
