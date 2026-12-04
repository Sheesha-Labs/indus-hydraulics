import 'server-only'
import {
  applyTemplate,
  buildQuotation,
  docDate,
  resolveTerms,
  templateOptions,
  termsForDocument,
  type DocumentData,
  type Letterhead,
  type ResolvedTerm,
  type TermsValues,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { PdfAssets } from '@indus/ops-pdf'
import { renderDocumentPdf } from '@indus/ops-pdf'
import { peek } from '../numbering/allocate'
import { revisionNumberPreview } from '../numbering/revision'
import { revisionMetaFor } from './revise'
import { perLineValidityNote } from './validity'
import { loadLetterhead } from '../documents/assets'
import { toClientSafeQuotation } from '../documents/mappers'
import { getActiveTemplate } from '../documents/templates'
import { renderDeviationList } from '../quotes/deviations'
import { getSettings } from '../settings/get'

/**
 * The client quotation as a document (S17-T03, board 156; ADR-13, ADR-14): one DocumentData for the screen, the
 * PDF and (S18) the client page, built only from toClientSafeQuotation. Notes in the board's order: deviations,
 * assumptions and answered questions printed under the quotation, terms (the preset's clauses, each with this
 * quotation's own wording when the Owner changed it), the validity sentence and, when chosen, the VAT line. The
 * bank block comes from the confirmed block only (open item 1); the signature is the Owner's; the stamp is left
 * off when the Owner chose "Make without stamp".
 */
export interface QuotationTermsState {
  presetId: string | null
  presetName: string | null
  terms: (ResolvedTerm & { overridden: boolean })[]
  /** "Client RFQ asks 60 days payment; preset says 30" */
  differs: string[]
}

export interface QuotationDoc {
  data: DocumentData
  letterhead: Letterhead
  assets: PdfAssets
  /** What the number field shows: the number, or the next free one, or null while the sequence is unseeded. */
  numberShown: string | null
  seeded: boolean
  bankConfirmed: boolean
  stampOnFile: boolean
  terms: QuotationTermsState
}

export interface TermsDiffer {
  overrides?: Record<string, string>
  priceSchedule?: {
    fileId: string
    fileName: string
    sheet: string
    rows: number
    /** The filled copy, attached beside the PDF on approval. */
    filledFileId?: string
    filledName?: string
    skipped?: { cell: string; why: string }[]
  } | null
}

const DAY = 86_400_000

export async function quotationTerms(
  quotationId: string
): Promise<QuotationTermsState & { context: TermsValues }> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      validityDays: true,
      incoterm: true,
      incotermPlace: true,
      termsDiffer: true,
      enquiry: { select: { requestedPayment: true } },
      termsPreset: {
        select: {
          id: true,
          name: true,
          clauses: {
            select: {
              position: true,
              variableValues: true,
              clause: {
                select: {
                  code: true,
                  title: true,
                  category: true,
                  body: true,
                  locked: true,
                  approvalRule: true,
                  variables: true,
                  archivedAt: true,
                },
              },
            },
          },
        },
      },
    },
  })
  const context: TermsValues = {
    validity_days: q.validityDays,
    ...(q.incoterm ? { incoterm: q.incoterm } : {}),
    ...(q.incotermPlace ? { delivery_place: q.incotermPlace } : {}),
  }
  const overrides = ((q.termsDiffer ?? {}) as TermsDiffer).overrides ?? {}
  const resolved = q.termsPreset
    ? resolveTerms(
        {
          clauses: q.termsPreset.clauses
            .filter((c) => !c.clause.archivedAt)
            .map((c) => ({
              code: c.clause.code,
              title: c.clause.title,
              category: c.clause.category,
              body: c.clause.body,
              locked: c.clause.locked,
              approvalRule: c.clause.approvalRule,
              defaults: (c.clause.variables ?? {}) as TermsValues,
              values: (c.variableValues ?? {}) as TermsValues,
              position: c.position,
            })),
        },
        {},
        context
      )
    : []
  const terms = resolved.map((t) =>
    overrides[t.code]
      ? { ...t, text: overrides[t.code]!, error: null, overridden: true }
      : { ...t, overridden: false }
  )
  const differs: string[] = []
  const asked = q.enquiry.requestedPayment?.trim()
  const payment = terms.find((t) => t.category === 'payment')
  if (asked && payment) {
    const n = (s: string) => /(\d{1,3})\s*days?/i.exec(s)?.[1] ?? null
    const a = n(asked)
    const p = n(payment.text)
    if (a && p && a !== p) differs.push(`Client RFQ asks ${a} days payment; preset says ${p}`)
    else if (!a && !p && asked.toLowerCase() !== payment.text.toLowerCase())
      differs.push(`Client RFQ asks “${asked}” for payment`)
  }
  return {
    presetId: q.termsPreset?.id ?? null,
    presetName: q.termsPreset?.name ?? null,
    terms,
    differs,
    context,
  }
}

export async function quotationDocument(
  quotationId: string,
  opts: { number?: string; date?: string } = {}
): Promise<QuotationDoc> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      number: true,
      kind: true,
      baseNumber: true,
      revision: true,
      printChangesNote: true,
      currency: true,
      enquiryId: true,
      vatNoteLine: true,
      stampMode: true,
      quotationDate: true,
      validityDays: true,
      validUntil: true,
    },
  })
  const [owner, [vat, assets]] = [
    await opsDb.user.findFirst({
      where: { role: 'owner', status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true },
    }),
    await getSettings(['vat', 'company.assets'] as const),
  ]
  // S23-T02: a revision shows the number it will take (INDUS/Q<base>-R<n>), not the next free base.
  const next = q.number
    ? null
    : q.kind === 'revision' && q.baseNumber !== null && q.revision > 1
      ? await revisionNumberPreview(opsDb, q.baseNumber, q.revision)
      : await peek(opsDb, 'quotation')
  const deviations = await renderDeviationList(q.enquiryId)
  const printed = await opsDb.enquiryAssumption.findMany({
    where: { enquiryId: q.enquiryId, printOnQuotation: true },
    orderBy: { createdAt: 'asc' },
    select: { text: true, line: { select: { no: true } } },
  })
  const answers = await opsDb.clientQuestion.findMany({
    where: { enquiryId: q.enquiryId, printOnQuotation: true, answerText: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: { answerText: true, line: { select: { no: true } } },
  })
  const t = await quotationTerms(quotationId)
  const changes = q.kind === 'revision' ? await revisionMetaFor(quotationId) : null
  const perLine = await perLineValidityNote(quotationId)
  const date =
    opts.date ??
    q.quotationDate?.toISOString().slice(0, 10) ??
    new Date().toISOString().slice(0, 10)
  const until =
    q.validUntil?.toISOString().slice(0, 10) ??
    new Date(Date.parse(`${date}T00:00:00Z`) + q.validityDays * DAY).toISOString().slice(0, 10)
  const assumptionsText = [
    ...printed.map((a) => (a.line ? `Line ${a.line.no}: ${a.text}` : a.text)),
    ...answers.map((a) => (a.line ? `Line ${a.line.no}: ${a.answerText}` : a.answerText!)),
  ]
  const notes = [
    ...(deviations.length ? [{ label: 'Deviations', text: deviations.join(' · ') }] : []),
    ...(assumptionsText.length
      ? [{ label: 'Assumptions', text: assumptionsText.join(' · ') }]
      : []),
    {
      label: 'Validity',
      text: `This quotation is valid until ${docDate(until)}.${perLine ? ` ${perLine}` : ''}`,
    },
    // S23-T02: "Changes from R<n-1>" when ticked (the same text in the HTML and the PDF).
    ...(q.kind === 'revision' && q.printChangesNote && changes
      ? [{ label: changes.noteLabel, text: changes.noteText }]
      : []),
    ...(q.vatNoteLine ? [{ label: 'VAT', text: vat.localWording }] : []),
  ]
  const safe = await toClientSafeQuotation(quotationId, {
    date,
    ...(opts.number ? {} : next ? { previewNumber: `${next} · next free` } : {}),
    notes,
  })
  const shownNumber = opts.number ?? q.number
  const active = await getActiveTemplate('quotation')
  const { letterhead, assets: images } = await loadLetterhead({
    role: 'client',
    currency: q.currency,
    signerId: owner?.id ?? null,
  })
  const bankConfirmed = letterhead.bank.lines.length > 0
  const data = applyTemplate(
    buildQuotation(shownNumber ? { ...safe, number: shownNumber } : safe, {
      template: templateOptions('quotation', active.definition),
      terms: termsForDocument(t.terms),
      bank: bankConfirmed ? { lines: letterhead.bank.lines } : null,
      signer: { name: owner?.name ?? 'Sales', role: 'Sales' },
      previewLabel: 'INDUS/Q · not numbered yet',
    }),
    active.definition
  )
  const stampOnFile = !!assets.stampFileId
  const { stamp: _stamp, ...withoutStamp } = images
  return {
    data,
    letterhead,
    assets: q.stampMode === 'no_stamp' ? withoutStamp : images,
    numberShown: shownNumber ?? (next ? `${next} · next free` : null),
    seeded: !!shownNumber || next !== null,
    bankConfirmed,
    stampOnFile,
    terms: { presetId: t.presetId, presetName: t.presetName, terms: t.terms, differs: t.differs },
  }
}

/** The PDF of the document as built (Draft stamp for a preview). Pure render; storage stays with the caller. */
export async function quotationPdf(doc: QuotationDoc, draft: boolean): Promise<Uint8Array> {
  return renderDocumentPdf(doc.data, doc.letterhead, doc.assets, { draft })
}
