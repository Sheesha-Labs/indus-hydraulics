import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { allIndusQ, directoryCompanies, directoryHeader, importConfidence } from '@indus/ops-core'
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
 *
 * A spreadsheet whose header is the directory template (ops-core directory-rows: name, type, domain or
 * contact_email …) is a list of companies, not an enquiry: each company becomes a company candidate for board 118
 * (2026-12-05, the supplier directory seed).
 */
const FILES_PAGE = 20
const json = (v: unknown) => v as Prisma.InputJsonValue

type Parsed = Awaited<ReturnType<typeof parseBytes>>

const columnIndex = (letters: string) =>
  [...letters.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1

/** The first visible sheet as rows of strings, when its header row is the directory template. */
function directorySheet(doc: Parsed) {
  if (doc.kind !== 'sheet') return null
  for (const sheet of doc.grid.sheets.filter((s) => !s.hidden)) {
    const rows = sheet.rows
      .filter((r) => !r.hidden)
      .map((r) => {
        const out: string[] = []
        for (const c of r.cells) out[columnIndex(c.c)] = c.v
        return Array.from(out, (v) => v ?? '')
      })
    const header = rows[0]
    const at = header ? directoryHeader(header) : null
    if (at) return { at, rows: rows.slice(1) }
  }
  return null
}

function textOf(doc: Parsed): string {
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
  let directoryCompaniesRead = 0
  for (const f of files) {
    const bytes = await readStoredBytes(f)
    const doc: Parsed | null = bytes
      ? await parseBytes(bytes, f.filename).catch(() => ({ kind: 'other' }) as never)
      : null
    const dir = doc ? directorySheet(doc) : null
    if (dir) {
      for (const company of directoryCompanies(dir.rows, dir.at)) {
        await upsertCandidate({
          jobId: input.job.id,
          entity: 'company',
          sourceSystem: 'uploaded_files',
          sourceKey: company.key,
          payload: json(company.payload),
          // No flags: a flagged company would need a choice board 118 cannot offer; doubt shows as Likely instead.
          evidence: json([
            `Directory list ${f.filename}${company.ask.length ? ` (check: ${company.ask.join(', ')})` : ''}`,
          ]),
          confidence: company.confidence,
        })
        directoryCompaniesRead += 1
      }
      continue
    }
    const text = doc ? textOf(doc) : ''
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
    counters: {
      filesRead: files.length,
      fileQuotations: quotations,
      filesUnreadable: unreadable,
      directoryCompanies: directoryCompaniesRead,
    },
  }
}

export const UPLOADED_PART: StagePart = {
  name: 'dropped folders',
  sources: ['uploaded_files'],
  run: uploadedFilesPage,
}
