import 'server-only'
import { isResolved, resolveSpan, type SourceSpanDraft } from '@indus/ops-ai'
import {
  bidValidUntilOf,
  localDateKey,
  requirementKey,
  shortDocName,
  validityAgainstTender,
  type EvidenceKind,
  type RequirementCategoryValue,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import {
  ESCALATE_PAGES,
  ESCALATE_UNSURE_SHARE,
  ESCALATION_MODEL,
  EXTRACT_MODEL,
  planChunks,
  type Chunk,
} from '../../intake/extract'
import { parseBytes, readStoredBytes } from '../../intake/parse/index'
import { saveSpans, spanSourceOf } from '../../intake/spans'
import {
  PROMPT_VERSION,
  SYSTEM_PARTS,
  tenderRequirementsSchema,
  tenderRequirementsUser,
  type ExtractedRequirement,
  type TenderRequirementsOutput,
} from '../prompts/tender-requirements.v1'
import { registerAction } from '../registry'
import type { ParsedDocument } from '../../intake/parse/types'
import type {
  ActionAi,
  ActionDefinition,
  Check,
  EffectResult,
  ProposalDraft,
  ProposeOutcome,
} from '../types'
import { TENDER_REQUIREMENTS_EXTRACTED } from '../../tenders/plan'
import { writeTracked } from '../write-tracked'

/**
 * `tender_requirements` (S32-T02, board 173; Careful = Do and tell). One tender document (or addendum) of a tender
 * enquiry, read for what the bid must provide:
 *
 *   gather   the document, its stored file, the tender (closing, validity, buyer) and Indus's company documents
 *   propose  the file re-read from Storage (no database); Sonnet 5.5 by chunk (PDF over 40 pages in 20-page
 *            chunks, one page of overlap, three at a time); a document over 15 pages starts on Opus 5.5, and a
 *            Sonnet read with more than 20 % Unsure rows is read once more on Opus 5.5 (ADR-08)
 *   verify   every quote resolved to a source span (PDF text layer, sheet cell, Word coordinates, a scanned page's
 *            frame); a row whose quote does not resolve, or that the model was unsure about, is a question and is
 *            never written. Confidence by code: resolved and the evidence fits the category = Sure; a page frame
 *            or a guessed evidence kind = Likely. Status: ready when a company document on file is valid at
 *            closing, or when the bid pack itself meets it; missing otherwise
 *   effect   (and onProposed, so the rows show while a question waits) spans saved, requirements upserted by
 *            (tender, category + normalised text) so an addendum re-read updates instead of duplicating, and the
 *            approved makes remembered per buyer and commodity for the approved-make check (T04)
 */
export interface TenderReqInput {
  documentId: string
  tenderId: string
  enquiryId: string
  tenderRef: string
  buyerCompanyId: string | null
  storedFileId: string
  bucket: string
  path: string
  filename: string
  docName: string
  today: string
  closingDate: string
  bidValidUntil: string | null
  bidValidityDays: number | null
  sizeBytes: number
  companyDocs: Array<{ id: string; kind: string; title: string; expiresAt: string | null }>
}

export interface TenderReqOut {
  failure: { kind: string; note: string } | null
  requirements: ExtractedRequirement[]
  model: string | null
  escalated: 'pages' | 'unsure_share' | null
}

export interface VerifiedRow {
  category: RequirementCategoryValue
  text: string
  key: string
  quote: string
  page: number | null
  evidenceKind: EvidenceKind
  confidence: 'sure' | 'likely'
  status: 'ready' | 'missing'
  complianceDocumentId: string | null
  note: string | null
  commodity: string | null
  approvedMakes: string[]
  span: SourceSpanDraft
}

export interface TenderReqVerified {
  failure: { kind: string; note: string } | null
  rows: VerifiedRow[]
  questions: Array<{ text: string; question: string; options: string[]; page: number | null }>
  escalated: TenderReqOut['escalated']
}

const CONSISTENT: Partial<Record<RequirementCategoryValue, EvidenceKind[]>> = {
  approved_makes: ['approved_makes'],
  form: ['signed_by_owner'],
  submission: ['bid_pack', 'none'],
  commercial: ['bid_pack', 'none', 'signed_by_owner'],
  technical: ['supplier_certificates', 'company_document', 'none'],
  other: ['company_document', 'signed_by_owner', 'none'],
}

const addUsd = (a: string, b: string) => (Number(a) + Number(b)).toFixed(6)

async function mapLimit<T, R>(xs: readonly T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length)
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length) }, async () => {
      while (i < xs.length) {
        const k = i++
        out[k] = await f(xs[k]!)
      }
    })
  )
  return out
}

/** Every chunk read on one model; pages mapped back to the document; repeats (overlap pages) dropped. */
async function readAll(
  chunks: readonly Chunk[],
  ai: ActionAi,
  model: string,
  today: string
): Promise<
  | { ok: true; rows: ExtractedRequirement[]; costUsd: string; callIds: string[] }
  | { ok: false; reason: string; detail: string; costUsd: string; callIds: string[] }
> {
  let cost = '0.000000'
  const callIds: string[] = []
  const results = await mapLimit(chunks, 3, async (c) => {
    const r = await ai.call({
      route: 'extract',
      model,
      effort: 'medium',
      system: SYSTEM_PARTS,
      user: tenderRequirementsUser({ today, describe: c.describe, text: c.text }),
      attachments: c.attachments,
      zod: tenderRequirementsSchema,
      maxTokens: 16_000,
      promptVersion: PROMPT_VERSION,
    })
    cost = addUsd(cost, r.costUsd)
    callIds.push(...r.callIds)
    return { r, pages: c.pages }
  })
  const bad = results.find((x) => !x.r.ok)
  if (bad && !bad.r.ok)
    return { ok: false, reason: bad.r.reason, detail: bad.r.detail, costUsd: cost, callIds }
  const seen = new Set<string>()
  const rows: ExtractedRequirement[] = []
  for (const { r, pages } of results) {
    if (!r.ok) continue
    for (const q of (r.value as TenderRequirementsOutput).requirements) {
      const key = requirementKey(q.category, q.text)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({ ...q, page: pages && q.page > 0 ? (pages[q.page - 1] ?? q.page) : q.page })
    }
  }
  return { ok: true, rows, costUsd: cost, callIds }
}

const unsureShareOf = (rows: readonly ExtractedRequirement[]) =>
  rows.length ? rows.filter((r) => r.unsure.trim()).length / rows.length : 0

export async function loadTenderReqInput(documentId: string): Promise<TenderReqInput> {
  const d = await opsDb.document.findUniqueOrThrow({
    where: { id: documentId },
    select: {
      id: true,
      kind: true,
      enquiryId: true,
      versions: {
        orderBy: { version: 'desc' },
        take: 1,
        select: {
          file: { select: { id: true, bucket: true, path: true, filename: true, sizeBytes: true } },
        },
      },
    },
  })
  const file = d.versions[0]?.file
  if (!d.enquiryId || !file)
    throw new Error('tender_requirements: the document has no file or enquiry')
  const [t, docs, mainCount] = await Promise.all([
    opsDb.tender.findUniqueOrThrow({
      where: { enquiryId: d.enquiryId },
      select: {
        id: true,
        tenderRef: true,
        buyerCompanyId: true,
        closingAt: true,
        buyerTimezone: true,
        bidValidUntil: true,
        bidValidityDays: true,
      },
    }),
    opsDb.complianceDocument.findMany({
      where: { companyId: null, archivedAt: null },
      select: { id: true, kind: true, title: true, expiresAt: true },
      orderBy: { expiresAt: 'desc' },
    }),
    opsDb.document.count({
      where: { enquiryId: d.enquiryId, kind: 'tender_document', createdAt: { lt: new Date() } },
    }),
  ])
  const closingDate = localDateKey(t.closingAt, t.buyerTimezone)
  return {
    documentId,
    tenderId: t.id,
    enquiryId: d.enquiryId,
    tenderRef: t.tenderRef,
    buyerCompanyId: t.buyerCompanyId,
    storedFileId: file.id,
    bucket: file.bucket,
    path: file.path,
    filename: file.filename,
    docName: shortDocName(file.filename, d.kind === 'tender_document' && mainCount <= 1),
    today: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', dateStyle: 'full' }).format(
      new Date()
    ),
    closingDate,
    bidValidUntil: bidValidUntilOf(
      closingDate,
      t.bidValidUntil?.toISOString().slice(0, 10) ?? null,
      t.bidValidityDays
    ),
    bidValidityDays: t.bidValidityDays,
    sizeBytes: Number(file.sizeBytes ?? 0),
    companyDocs: docs.map((c) => ({
      id: c.id,
      kind: c.kind,
      title: c.title,
      expiresAt: c.expiresAt?.toISOString().slice(0, 10) ?? null,
    })),
  }
}

async function parsed(input: TenderReqInput) {
  const bytes = await readStoredBytes({ bucket: input.bucket, path: input.path })
  if (!bytes)
    return {
      doc: { kind: 'unreadable', detail: 'The file is missing from storage' } as const,
      bytes,
    }
  return { doc: await parseBytes(bytes, input.filename), bytes }
}

/** Pure: the verified rows and questions from the model's rows and the resolver's spans. */
export function verifyRows(
  rows: readonly ExtractedRequirement[],
  spans: readonly SourceSpanDraft[],
  input: Pick<TenderReqInput, 'companyDocs' | 'closingDate' | 'bidValidUntil' | 'bidValidityDays'>
): Pick<TenderReqVerified, 'rows' | 'questions'> {
  const out: Pick<TenderReqVerified, 'rows' | 'questions'> = { rows: [], questions: [] }
  rows.forEach((r, i) => {
    const span = spans[i]!
    const page = r.page > 0 ? r.page : null
    if (r.unsure.trim() || !isResolved(span)) {
      out.questions.push({
        text: r.text,
        question:
          r.unsure.trim() ||
          `Could not find “${r.quote.slice(0, 80)}” in the document. Is this a requirement?`,
        options: r.options.length === 2 ? r.options : ['Yes, it applies', 'No, leave it out'],
        page,
      })
      return
    }
    const consistent = (CONSISTENT[r.category] ?? []).includes(r.evidenceKind)
    let status: VerifiedRow['status'] = r.evidenceKind === 'bid_pack' ? 'ready' : 'missing'
    let complianceDocumentId: string | null = null
    let note: string | null = null
    if (r.evidenceKind === 'company_document' && r.companyDocumentKind !== 'none') {
      const doc = input.companyDocs.find((c) => c.kind === r.companyDocumentKind)
      if (doc) {
        const v = validityAgainstTender({
          expiresAt: doc.expiresAt,
          closingDate: input.closingDate,
          bidValidUntil: input.bidValidUntil,
          bidValidityDays: input.bidValidityDays,
        })
        complianceDocumentId = doc.id
        if (v.status !== 'expired_at_closing') status = 'ready'
        if (v.status === 'lapses_during_validity' || v.status === 'expired_at_closing')
          note = `${doc.title} ${v.sentence}`
      }
    }
    out.rows.push({
      category: r.category,
      text: r.text.slice(0, 240),
      key: requirementKey(r.category, r.text),
      quote: r.quote,
      page: span.page ?? page,
      evidenceKind: r.evidenceKind,
      confidence: consistent && span.resolved !== 'page_only' ? 'sure' : 'likely',
      status,
      complianceDocumentId,
      note,
      commodity: r.commodity.trim() || null,
      approvedMakes:
        r.category === 'approved_makes' ? r.approvedMakes.map((m) => m.trim()).filter(Boolean) : [],
      span,
    })
  })
  return out
}

/** The model side, from a parsed document (the action and the eval suite share it). No database. */
export async function readTenderDocument(
  doc: ParsedDocument,
  bytes: Uint8Array | null,
  ai: ActionAi,
  today: string
): Promise<ProposeOutcome<TenderReqOut>> {
  const fail = (kind: string, note: string) => ({
    ok: true as const,
    out: { failure: { kind, note }, requirements: [], model: null, escalated: null },
    costUsd: '0.000000',
    model: null,
    promptVersion: null,
    callIds: [],
  })
  if (['password_protected', 'unreadable', 'unsupported', 'zip'].includes(doc.kind))
    return fail(doc.kind, 'detail' in doc && doc.detail ? doc.detail : 'The file could not be read')
  const chunks = await planChunks(doc, bytes)
  if (!chunks.length) return fail('unreadable', 'Nothing in the file to read')
  const long = doc.kind === 'pdf' && doc.pageCount > ESCALATE_PAGES
  const first = long ? ESCALATION_MODEL : EXTRACT_MODEL
  const run1 = await readAll(chunks, ai, first, today)
  if (!run1.ok) return run1
  let final = run1
  let model = first
  let cost = run1.costUsd
  const callIds = [...run1.callIds]
  let escalated: TenderReqOut['escalated'] = long ? 'pages' : null
  if (!long && unsureShareOf(run1.rows) > ESCALATE_UNSURE_SHARE) {
    const run2 = await readAll(chunks, ai, ESCALATION_MODEL, today)
    cost = addUsd(cost, run2.costUsd)
    callIds.push(...run2.callIds)
    if (run2.ok) {
      final = run2
      model = ESCALATION_MODEL
      escalated = 'unsure_share'
    }
  }
  return {
    ok: true,
    out: { failure: null, requirements: final.rows, model, escalated },
    costUsd: cost,
    model,
    promptVersion: PROMPT_VERSION,
    callIds,
  }
}

/** Every requirement's quote resolved against the parsed document (unresolved when there is nothing to match). */
export function resolveRequirementSpans(
  doc: ParsedDocument,
  sourceId: string,
  rows: readonly ExtractedRequirement[]
): SourceSpanDraft[] {
  const src = spanSourceOf(doc, sourceId)
  return rows.map((r, i) =>
    src
      ? resolveSpan(src, {
          field: `requirement.${i}`,
          quote: r.quote,
          page: r.page > 0 ? r.page : null,
          sheet: r.sheet || null,
          cellRef: r.cellRef || null,
        })
      : {
          field: `requirement.${i}`,
          sourceKind: 'pdf',
          sourceId,
          page: null,
          sheet: null,
          cellRef: null,
          charStart: null,
          charEnd: null,
          bbox: null,
          quote: r.quote,
          resolved: 'unresolved',
          textHash: null,
        }
  )
}

const definition: ActionDefinition<TenderReqInput, TenderReqOut> = {
  key: 'tender_requirements',
  group: 'enquiries',
  aiPurpose: 'extract',
  external: false,
  concurrencyGroup: 'tenders',
  surface: 'review',

  estimate: (input) => ({
    chars: Math.min(400_000, input.sizeBytes * 2 || 40_000),
    maxTokens: 16_000,
  }),

  async gather({ request }) {
    const input = await loadTenderReqInput(request.subjectId)
    return { input, versions: { document: input.documentId, file: input.storedFileId } }
  },

  async propose(input, ai) {
    const { doc, bytes } = await parsed(input)
    return readTenderDocument(doc, bytes, ai, input.today)
  },

  async verify(out, input) {
    if (out.failure)
      return {
        out: { failure: out.failure, rows: [], questions: [], escalated: null } as never,
        checks: [{ label: 'File', status: 'fail', detail: out.failure.note }],
        confidence: 'unsure',
        unsure: [{ field: 'file', why: out.failure.note }],
      }
    const { doc } = await parsed(input)
    const spans = resolveRequirementSpans(doc, input.storedFileId, out.requirements)
    const v = verifyRows(out.requirements, spans, input)
    const pageOnly = v.rows.filter((r) => r.span.resolved === 'page_only').length
    const checks: Check[] = [
      {
        label: 'Requirements read',
        status: v.rows.length ? 'pass' : 'warn',
        detail: `${v.rows.length} from ${input.docName}`,
      },
      {
        label: 'Sources',
        status: v.questions.length ? 'warn' : 'pass',
        detail: `${v.rows.length} quoted from the page · ${v.questions.length} to ask${pageOnly ? ` · ${pageOnly} on scanned pages` : ''}`,
      },
    ]
    if (out.escalated)
      checks.push({
        label: 'Read again',
        status: 'pass',
        detail:
          out.escalated === 'pages'
            ? 'Over 15 pages: read on Opus 5.5'
            : 'Many unclear rows: read again on Opus 5.5',
      })
    const verified: TenderReqVerified = { failure: null, ...v, escalated: out.escalated }
    return {
      out: verified as never,
      checks,
      confidence: v.questions.length
        ? 'unsure'
        : v.rows.some((r) => r.confidence === 'likely')
          ? 'likely'
          : 'sure',
      ...(v.questions.length
        ? { unsure: v.questions.map((q) => ({ field: q.text.slice(0, 60), why: q.question })) }
        : {}),
    }
  },

  toProposal(v, input): ProposalDraft {
    const o = v.out as unknown as TenderReqVerified
    const n = o.rows.length
    const q = o.questions.length
    return {
      headline: o.failure
        ? `Could not read ${input.docName} of ${input.tenderRef}`
        : `Read ${input.docName}: ${n} requirement${n === 1 ? '' : 's'}${q ? ` · ${q} need${q === 1 ? 's' : ''} you` : ''}`,
      reasons: o.rows.slice(0, 6).map((r) => ({ text: `${r.text} (“${r.quote.slice(0, 120)}”)` })),
      preview: {
        kind: 'tender_requirements',
        rows: o.rows.map((r) => ({
          category: r.category,
          text: r.text,
          page: r.page,
          status: r.status,
        })),
        questions: o.questions,
      } as never,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: o.failure?.note ?? (q ? o.questions.map((x) => x.question).join(' · ') : null),
      onApproveText: q
        ? 'The requirements read are on the tender already; approving notes the questions as seen'
        : 'The requirements are on the tender',
    }
  },

  async onProposed(tx, verified, ctx) {
    return write(
      tx,
      verified.out as unknown as TenderReqVerified,
      ctx.request.subjectId,
      ctx.actionId
    )
  },

  async effect(tx, verified, ctx) {
    return write(
      tx,
      verified.out as unknown as TenderReqVerified,
      ctx.request.subjectId,
      ctx.actionId
    )
  },
}

/** Spans, requirements (upserted by key) and remembered approved makes, in the caller's transaction. */
export async function write(
  tx: Prisma.TransactionClient,
  o: TenderReqVerified,
  documentId: string,
  actionId: string
): Promise<EffectResult> {
  if (o.failure || !o.rows.length) return { note: o.failure?.note ?? 'No requirements found' }
  const input = await tx.document.findUniqueOrThrow({
    where: { id: documentId },
    select: { enquiryId: true },
  })
  const t = await tx.tender.findUniqueOrThrow({
    where: { enquiryId: input.enquiryId! },
    select: {
      id: true,
      tenderRef: true,
      buyerCompanyId: true,
      requirements: {
        select: { id: true, category: true, text: true, status: true, position: true },
      },
    },
  })
  const existing = new Map(t.requirements.map((r) => [requirementKey(r.category, r.text), r]))
  const spanIds = await saveSpans(
    o.rows.map((r) => r.span),
    tx
  )
  let position = t.requirements.reduce((m, r) => Math.max(m, r.position), 0)
  let created = 0
  let updated = 0
  await writeTracked(
    tx,
    {
      actor: { kind: 'assistant' },
      actionId,
      subjectType: 'enquiry',
      subjectId: input.enquiryId!,
      changes: [
        {
          field: 'tender.requirements',
          before: t.requirements.length,
          after: null,
          kind: 'documents',
        },
      ],
      note: `Requirements read from a tender document`,
    },
    async (w) => {
      for (const [i, r] of o.rows.entries()) {
        const data = {
          category: r.category as $Enums.RequirementCategory,
          text: r.text,
          sourceDocumentId: documentId,
          sourcePage: r.page,
          sourceSpanId: spanIds[i] ?? null,
          sourceQuote: r.quote,
          confidence: r.confidence as $Enums.Confidence,
          evidenceKind: r.evidenceKind,
          complianceDocumentId: r.complianceDocumentId,
          note: r.note,
          extractedByActionId: actionId,
        }
        const was = existing.get(r.key)
        if (was) {
          // A person's status stays; a re-read refreshes the source and the evidence.
          await w.tenderRequirement.update({ where: { id: was.id }, data })
          updated += 1
        } else {
          position += 1
          await w.tenderRequirement.create({
            data: { tenderId: t.id, status: r.status, position, ...data },
          })
          created += 1
        }
        if (r.category === 'approved_makes' && t.buyerCompanyId && r.commodity)
          for (const make of r.approvedMakes)
            await w.approvedMake.upsert({
              where: {
                buyerId_commodity_make: { buyerId: t.buyerCompanyId, commodity: r.commodity, make },
              },
              create: {
                buyerId: t.buyerCompanyId,
                tenderId: t.id,
                commodity: r.commodity,
                make,
                sourceRef: t.tenderRef,
                sourcePage: r.page,
                sourceSpanId: spanIds[i] ?? null,
                lastTenderRef: t.tenderRef,
              },
              update: {
                lastTenderRef: t.tenderRef,
                sourcePage: r.page,
                sourceSpanId: spanIds[i] ?? null,
              },
            })
      }
    }
  )
  return {
    note: `${created} requirement${created === 1 ? '' : 's'} added${updated ? ` · ${updated} refreshed` : ''}${o.questions.length ? ` · ${o.questions.length} to ask` : ''}`,
    // S32-T04: a list of approved makes may have arrived; the check runs after the commit.
    emit: [
      {
        name: TENDER_REQUIREMENTS_EXTRACTED,
        id: `tender-req:${documentId}:${actionId}`,
        data: { enquiryId: input.enquiryId!, documentId },
      },
    ],
  }
}

registerAction(definition)

export { definition as tenderRequirementsDefinition }
