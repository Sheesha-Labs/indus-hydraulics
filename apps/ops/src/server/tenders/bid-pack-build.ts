import 'server-only'
import { createHash } from 'node:crypto'
import { completeness, scanText, type DenyTerm, type HouseDocument } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { renderDocumentPdf } from '@indus/ops-pdf'
import { zipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { TX_OPTIONS } from '../../lib/tx-options'
import { raiseNotification } from '../notify/raise'
import { loadLetterhead } from '../documents/assets'
import { enquiryDenyList } from '../identity/client-bound'
import { officeProps } from '../identity/extract-file-meta'
import { parseBytes, readStoredBytes } from '../intake/parse/index'
import { getCompanyLegalName, getSetting } from '../settings/get'
import { OPS_BUCKETS } from '../storage/buckets'
import { getStorage } from '../storage/storage'
import { packInputs, refreshItems } from './bid-pack'
import { fillPricedSchedule } from './priced-schedule'

/**
 * Building the bid pack (S32-T05, `ops.tender.bidpack.build`). Three steps, each short and holding no connection
 * across file work: start (refresh the items, open build v<n>); documents (render the compliance statement and the
 * deviation list from client-safe data, fill the priced schedule from an Owner-approved quotation); assemble
 * (collect every file the items carry, run the reverse identifier check on each file's name, metadata and text —
 * any supplier name, domain or reference stops the build with the finding — merge the PDFs, ZIP everything, store,
 * finish). Nothing is submitted here.
 */
type Generated = {
  compliance: string
  deviations: string | null
  schedule: string | null
  scheduleMissing: string | null
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const safeName = (s: string) =>
  s
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'file'

async function store(
  tenderId: string,
  version: number,
  name: string,
  bytes: Uint8Array,
  mime: string
): Promise<string> {
  const key = `tenders/${tenderId}/v${version}/${name.replace(/[^a-z0-9.-]+/gi, '-').toLowerCase()}`
  await getStorage().upload(OPS_BUCKETS.documents, key, bytes, mime)
  const f = await opsDb.storedFile.create({
    data: {
      bucket: OPS_BUCKETS.documents,
      path: key,
      filename: name,
      mimeType: mime,
      sizeBytes: bytes.length,
      sha256: sha(bytes),
      source: 'generated',
    },
    select: { id: true },
  })
  return f.id
}

export async function startBuild(
  tenderId: string,
  requestedById: string | null
): Promise<{ buildId: string; version: number }> {
  return opsDb.$transaction(async (tx) => {
    await refreshItems(tx, tenderId)
    const last = await tx.bidPackBuild.findFirst({
      where: { tenderId },
      orderBy: { version: 'desc' },
      select: { version: true },
    })
    const version = (last?.version ?? 0) + 1
    const b = await tx.bidPackBuild.create({
      data: { tenderId, version, status: 'running', requestedById, startedAt: new Date() },
      select: { id: true },
    })
    return { buildId: b.id, version }
  }, TX_OPTIONS)
}

export async function renderPackDocuments(buildId: string): Promise<Generated> {
  const b = await opsDb.bidPackBuild.findUniqueOrThrow({
    where: { id: buildId },
    select: { tenderId: true, version: true },
  })
  const i = await packInputs(opsDb, b.tenderId)
  const t = await opsDb.tender.findUniqueOrThrow({
    where: { id: b.tenderId },
    select: {
      tenderRef: true,
      buyerName: true,
      closingAt: true,
      requirements: {
        orderBy: { position: 'asc' },
        select: { text: true, status: true, sourcePage: true, category: true },
      },
    },
  })
  const deviations = await opsDb.deviation.findMany({
    where: { enquiryLine: { enquiryId: i.enquiryId }, status: 'accepted' },
    orderBy: { createdAt: 'asc' },
    select: {
      field: true,
      asked: true,
      offered: true,
      printText: true,
      enquiryLine: { select: { no: true } },
    },
  })
  const { letterhead, assets } = await loadLetterhead({ role: 'client' })
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date())
  const head = (title: string): Omit<HouseDocument, 'blocks'> => ({
    layout: 'house',
    kind: 'quotation',
    eyebrow: 'Tender',
    title,
    no: t.tenderRef,
    meta: [
      { label: 'Tender', value: t.tenderRef },
      { label: 'Date', value: date },
    ],
    footLabel: title,
    party: [{ label: 'To', name: t.buyerName ?? 'The buyer', lines: [] }],
  })
  const statement = (r: { status: string; category: string }) =>
    r.status === 'not_applicable'
      ? 'Not applicable'
      : deviations.length && (r.category === 'technical' || r.category === 'approved_makes')
        ? 'Complies except the listed deviations'
        : 'Complies'
  const compliance: HouseDocument = {
    ...head('Compliance statement'),
    blocks: [
      {
        t: 'table',
        cols: ['No.', 'Requirement', 'Tender ref.', 'Statement'],
        rows: t.requirements.map((r, n) => ({
          cells: [
            { v: String(n + 1) },
            { v: r.text },
            { v: r.sourcePage ? `p.${r.sourcePage}` : '—' },
            { v: statement(r) },
          ],
        })),
      },
    ],
  }
  const generated: Generated = {
    compliance: await store(
      b.tenderId,
      b.version,
      'Compliance statement.pdf',
      await renderDocumentPdf(compliance, letterhead, assets),
      'application/pdf'
    ),
    deviations: null,
    schedule: null,
    scheduleMissing: null,
  }
  if (deviations.length) {
    const list: HouseDocument = {
      ...head('Deviation list'),
      blocks: [
        {
          t: 'table',
          cols: ['No.', 'Line', 'Deviation'],
          rows: deviations.map((d, n) => ({
            cells: [
              { v: String(n + 1) },
              { v: String(d.enquiryLine.no) },
              { v: d.printText ?? `${d.field}: ${d.offered ?? ''} in place of ${d.asked ?? ''}` },
            ],
          })),
        },
      ],
    }
    generated.deviations = await store(
      b.tenderId,
      b.version,
      'Deviation list.pdf',
      await renderDocumentPdf(list, letterhead, assets),
      'application/pdf'
    )
  }
  if (!i.schedule)
    generated.scheduleMissing = 'The buyer’s schedule (XLSX) is not among the tender documents'
  else if (i.pricing.state !== 'approved' || !i.pricing.quotationId)
    generated.scheduleMissing = 'Waiting for approved pricing'
  else {
    const file = await opsDb.storedFile.findUniqueOrThrow({
      where: { id: i.schedule.fileId },
      select: { bucket: true, path: true },
    })
    const bytes = await readStoredBytes(file)
    const lines = await opsDb.quotationLine.findMany({
      where: { quotationId: i.pricing.quotationId },
      orderBy: { position: 'asc' },
      select: {
        lineNo: true,
        rate: true,
        amount: true,
        leadText: true,
        sourceQuoteLine: { select: { offeredMake: true } },
      },
    })
    const r = bytes
      ? await fillPricedSchedule(
          bytes,
          lines.map((l) => ({
            lineNo: l.lineNo,
            rate: l.rate ? Number(l.rate) : null,
            amount: l.amount ? Number(l.amount) : null,
            make: l.sourceQuoteLine?.offeredMake ?? null,
            leadText: l.leadText,
          })),
          (await getCompanyLegalName()) ?? ''
        )
      : ({ ok: false, reason: 'The buyer’s schedule is missing from storage' } as const)
    if (r.ok)
      generated.schedule = await store(
        b.tenderId,
        b.version,
        `Priced schedule - ${safeName(i.schedule.filename)}`,
        r.bytes,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      )
    else generated.scheduleMissing = r.reason
  }
  return generated
}

interface PackFile {
  folder: string
  name: string
  fileId: string
}

/** Every file a pack item carries, in item order. Technical documents come only from what a person attached. */
async function packFiles(tenderId: string, g: Generated): Promise<PackFile[]> {
  const items = await opsDb.bidPackItem.findMany({
    where: { tenderId, status: { not: 'not_applicable' } },
    orderBy: { position: 'asc' },
    select: { kind: true, label: true, documentIds: true, requirementId: true },
  })
  const reqs = await opsDb.tenderRequirement.findMany({
    where: {
      tenderId,
      status: { not: 'not_applicable' },
      OR: [{ complianceDocumentId: { not: null } }, { evidenceDocumentId: { not: null } }],
    },
    select: { complianceDocumentId: true, evidenceDocumentId: true, evidenceKind: true },
  })
  const docFile = async (documentId: string) =>
    (
      await opsDb.documentVersion.findFirst({
        where: { documentId },
        orderBy: { version: 'desc' },
        select: { fileId: true },
      })
    )?.fileId ?? null
  const out: PackFile[] = []
  for (const it of items) {
    const folder = safeName(it.label)
    if (it.kind === 'compliance_statement')
      out.push({ folder, name: 'Compliance statement.pdf', fileId: g.compliance })
    if (it.kind === 'deviation_list' && g.deviations)
      out.push({ folder, name: 'Deviation list.pdf', fileId: g.deviations })
    if (it.kind === 'company_documents') {
      for (const r of reqs.filter((x) => x.evidenceKind === 'company_document')) {
        if (r.complianceDocumentId) {
          const c = await opsDb.complianceDocument.findUnique({
            where: { id: r.complianceDocumentId },
            select: { fileId: true },
          })
          if (c?.fileId) out.push({ folder, name: '', fileId: c.fileId })
        }
        if (r.evidenceDocumentId) {
          const f = await docFile(r.evidenceDocumentId)
          if (f) out.push({ folder, name: '', fileId: f })
        }
      }
    }
    for (const d of it.documentIds) {
      const f = await docFile(d)
      if (f) out.push({ folder, name: '', fileId: f })
    }
  }
  const seen = new Set<string>()
  return out.filter((f) => (seen.has(f.fileId) ? false : (seen.add(f.fileId), true)))
}

export interface AssembleResult {
  status: 'done' | 'failed'
  findings: Array<{ file: string; term: string; kind: string }>
}

export async function assemblePack(buildId: string, g: Generated): Promise<AssembleResult> {
  const b0 = await opsDb.bidPackBuild.findUniqueOrThrow({
    where: { id: buildId },
    select: { tenderId: true, version: true },
  })
  const b = {
    ...b0,
    tender: await opsDb.tender.findUniqueOrThrow({
      where: { id: b0.tenderId },
      select: { tenderRef: true, enquiryId: true },
    }),
  }
  const deny: DenyTerm[] = await enquiryDenyList(b.tender.enquiryId)
  const files = await packFiles(b.tenderId, g)
  const rows = await opsDb.storedFile.findMany({
    where: { id: { in: [...files.map((f) => f.fileId), ...(g.schedule ? [g.schedule] : [])] } },
    select: { id: true, bucket: true, path: true, filename: true, mimeType: true },
  })
  const byId = new Map(rows.map((r) => [r.id, r]))
  const findings: AssembleResult['findings'] = []
  const loaded: Array<PackFile & { bytes: Uint8Array; mime: string; filename: string }> = []
  for (const f of [
    ...files,
    ...(g.schedule ? [{ folder: 'Priced schedule', name: '', fileId: g.schedule }] : []),
  ]) {
    const row = byId.get(f.fileId)
    if (!row) continue
    const bytes = await readStoredBytes(row)
    if (!bytes) continue
    const filename = f.name || row.filename
    // The reverse identifier check (ADR-13): name, metadata and text of every file that leaves.
    const surfaces = [filename]
    if (row.mimeType === 'application/pdf') {
      try {
        const pdf = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true })
        surfaces.push(
          pdf.getTitle() ?? '',
          pdf.getAuthor() ?? '',
          pdf.getSubject() ?? '',
          pdf.getKeywords() ?? '',
          pdf.getCreator() ?? '',
          pdf.getProducer() ?? ''
        )
      } catch {
        /* unreadable metadata: the text scan below still runs */
      }
    }
    if (/spreadsheetml|wordprocessingml/.test(row.mimeType))
      surfaces.push(...Object.values(await officeProps(bytes)))
    try {
      const doc = await parseBytes(bytes, filename)
      if ('text' in doc && typeof doc.text === 'string') surfaces.push(doc.text)
      if (doc.kind === 'pdf') surfaces.push(...doc.pages.map((p) => p.text))
      if (doc.kind === 'sheet') surfaces.push(...doc.chunks)
    } catch {
      /* not readable as text */
    }
    for (const h of scanText(surfaces.join('\n'), deny))
      findings.push({ file: filename, term: h.term, kind: h.kind })
    loaded.push({ ...f, bytes, mime: row.mimeType, filename })
  }
  if (findings.length) {
    await opsDb.bidPackBuild.update({
      where: { id: buildId },
      data: {
        status: 'failed',
        error: `Contains a supplier identifier · ${findings[0]!.file}`,
        identifierCheck: { passed: false, findings } as unknown as Prisma.InputJsonValue,
        finishedAt: new Date(),
      },
    })
    return { status: 'failed', findings }
  }
  const company = (await getCompanyLegalName()) ?? ''
  const merged = await PDFDocument.create()
  for (const f of loaded.filter((x) => x.mime === 'application/pdf')) {
    try {
      const src = await PDFDocument.load(f.bytes, { ignoreEncryption: true })
      for (const p of await merged.copyPages(src, src.getPageIndices())) merged.addPage(p)
    } catch {
      /* a PDF that cannot be merged still goes in the ZIP */
    }
  }
  merged.setTitle(`${b.tender.tenderRef} · ${company ? `${company} bid` : 'Bid'}`)
  merged.setAuthor('')
  merged.setProducer('')
  merged.setCreator('')
  merged.setSubject('')
  merged.setKeywords([])
  const pdfBytes = await merged.save()
  const used = new Set<string>()
  const entries: Record<string, Uint8Array> = { 'Bid pack.pdf': pdfBytes }
  for (const f of loaded) {
    let path = `${f.folder}/${safeName(f.filename)}`
    for (let n = 2; used.has(path); n += 1) path = `${f.folder}/${n} ${safeName(f.filename)}`
    used.add(path)
    entries[path] = f.bytes
  }
  const zipBytes = zipSync(entries, { level: 6 })
  const base = safeName(b.tender.tenderRef.replace(/\//g, '-'))
  const pdfFileId = await store(
    b.tenderId,
    b.version,
    `${base} bid pack.pdf`,
    pdfBytes,
    'application/pdf'
  )
  const zipFileId = await store(
    b.tenderId,
    b.version,
    `${base} bid pack.zip`,
    zipBytes,
    'application/zip'
  )
  const items = await opsDb.bidPackItem.findMany({ where: { tenderId: b.tenderId } })
  const c = completeness(
    items.map((it) => ({
      label: it.label,
      status: it.status,
      missingCount: it.status === 'missing' ? 1 : 0,
      stale: false,
      required: it.required,
      detail: it.note,
    }))
  )
  await opsDb.$transaction(async (tx) => {
    await tx.bidPackBuild.update({
      where: { id: buildId },
      data: {
        status: 'done',
        pdfFileId,
        zipFileId,
        xlsxFileId: g.schedule,
        missingItems: [
          ...c.missing,
          ...(g.scheduleMissing ? [{ label: 'Priced schedule', reason: g.scheduleMissing }] : []),
        ] as unknown as Prisma.InputJsonValue,
        identifierCheck: {
          passed: true,
          files: loaded.length,
          at: new Date().toISOString(),
        } as unknown as Prisma.InputJsonValue,
        finishedAt: new Date(),
      },
    })
    await tx.bidPackItem.updateMany({ where: { tenderId: b.tenderId }, data: { stale: false } })
    await tx.tender.update({ where: { id: b.tenderId }, data: { packFileId: pdfFileId } })
  }, TX_OPTIONS)
  return { status: 'done', findings: [] }
}

/** A failed step: the build is failed with a safe sentence (the P24 card's Retry asks for a new build). */
export async function failBuild(buildId: string, error: string): Promise<void> {
  await opsDb.bidPackBuild.update({
    where: { id: buildId },
    data: { status: 'failed', error: error.slice(0, 300), finishedAt: new Date() },
  })
}

export async function incompletePackRule(): Promise<'warn' | 'block'> {
  return (await getSetting('tenders')).incompletePackRule
}

/** The failure line for the person who asked (an in-app notice; the build row keeps the findings). */
export async function notifyBuildFailed(
  tenderId: string,
  buildId: string,
  version: number,
  finding: { file: string; term: string }
): Promise<void> {
  await raiseNotification({
    event: 'action_failed',
    severity: 'warning',
    title: `Bid pack v${version} stopped: a file names a supplier`,
    body: `${finding.file} contains “${finding.term}”. Replace the file and build again.`,
    dedupeKey: `bidpack-failed:${buildId}`,
    subjectType: 'tender',
    subjectId: tenderId,
  })
}
