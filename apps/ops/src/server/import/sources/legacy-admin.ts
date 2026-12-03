import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import {
  legacyKey,
  mapLegacyAccount,
  mapLegacyCallback,
  mapLegacyEnquiry,
  mapLegacyQuote,
  mapLegacySupplier,
  parseIndusQ,
  type LegacyAccount,
  type LegacyAccountContact,
  type LegacyCallbackRow,
  type LegacyEnquiryLineRow,
  type LegacyEnquiryRow,
  type LegacyQuoteLineRow,
  type LegacyQuoteRow,
  type LegacySupplier,
  type LegacySupplierContact,
} from '@indus/ops-core'
import { upsertCandidate } from '../candidates'
import { copyLegacyPdf } from '../legacy/files'
import { withLegacy, type LegacyReader, type LegacyTable } from '../legacy/db'
import type { StagePageInput, StagePageResult } from '../types'
import type { StagePart } from './compose'

/**
 * The old website admin as an import source (S20-T02b). Three parts:
 *   companies    accounts + contacts (clients), suppliers + contacts (research suppliers with contact evidence)
 *   enquiries    enquiries + lines, rfqs + lines, quotes + lines (INDUS/Q: also numbering evidence), supplier offers
 *                + lines (historic supplier prices), call-backs (closed)
 *   attachments  each quote's PDF copied once into ops-documents
 * 200 rows a page, keyset by id, one connection per step. The legacy counters are recorded as a note only: they are
 * not trustworthy (06 §5.1), so INDUS/Q evidence is per record.
 */
export const LEGACY_PAGE = 200

type Cursor = { table: LegacyTable | 'counters' | 'done'; after: string | null }

const SRC = 'legacy_admin' as const
const json = (v: unknown) => v as Prisma.InputJsonValue

async function pageOf<T extends { id: string }>(
  r: LegacyReader,
  table: LegacyTable,
  after: string | null
) {
  const rows = await r.page<T>(table, after, LEGACY_PAGE)
  return { rows, next: rows.length === LEGACY_PAGE ? rows.at(-1)!.id : null }
}

function advance(order: readonly Cursor['table'][], c: Cursor, next: string | null): Cursor {
  if (next) return { table: c.table, after: next }
  const i = order.indexOf(c.table)
  return { table: order[i + 1] ?? 'done', after: null }
}

/** The legacy URL for tests (a superuser over a stub schema); production reads OPS_IMPORT_DATABASE_URL. */
export const legacyOpts: { url?: string; schema?: string } = {}

const COMPANY_ORDER = ['accounts', 'suppliers', 'done'] as const

export async function legacyCompaniesPage(input: StagePageInput): Promise<StagePageResult> {
  const c = (input.cursor as Cursor | null) ?? { table: 'accounts', after: null }
  if (c.table === 'done')
    return { done: input.stage.done, total: input.stage.done, cursor: c, finished: true }
  const out = await withLegacy(async (r) => {
    let made = 0
    if (c.table === 'accounts') {
      const { rows, next } = await pageOf<LegacyAccount>(r, 'accounts', c.after)
      const contacts = await r.children<LegacyAccountContact>(
        'account_contacts',
        rows.map((a) => a.id)
      )
      for (const a of rows) {
        const m = mapLegacyAccount(
          a,
          contacts.filter((x) => x.accountId === a.id)
        )
        await upsertCandidate({
          jobId: input.job.id,
          entity: 'company',
          sourceSystem: SRC,
          sourceKey: legacyKey('accounts', a.id),
          payload: json(m.payload),
          evidence: json(m.evidence),
          confidence: m.confidence,
        })
        made += 1
      }
      return { made, cursor: advance(COMPANY_ORDER, c, next), counters: { clientsFound: made } }
    }
    const { rows, next } = await pageOf<LegacySupplier>(r, 'suppliers', c.after)
    const contacts = await r.children<LegacySupplierContact>(
      'supplier_contacts',
      rows.map((s) => s.id)
    )
    for (const s of rows) {
      const m = mapLegacySupplier(
        s,
        contacts.filter((x) => x.supplierId === s.id)
      )
      await upsertCandidate({
        jobId: input.job.id,
        entity: 'company',
        sourceSystem: SRC,
        sourceKey: legacyKey('suppliers', s.id),
        payload: json(m.payload),
        evidence: json(m.evidence),
        confidence: m.confidence,
      })
      made += 1
    }
    return { made, cursor: advance(COMPANY_ORDER, c, next), counters: { suppliersFound: made } }
  }, legacyOpts)
  if (!out)
    return {
      done: input.stage.done,
      total: input.stage.done,
      cursor: { table: 'done', after: null },
      finished: true,
      counters: { legacyNotConfigured: 1 },
    }
  return {
    done: input.stage.done + out.made,
    total: null,
    cursor: out.cursor,
    finished: out.cursor.table === 'done',
    counters: out.counters,
  }
}

const ENQUIRY_ORDER = [
  'enquiries',
  'rfqs',
  'quotes',
  'supplier_offers',
  'callback_leads',
  'counters',
  'done',
] as const

export async function legacyEnquiriesPage(input: StagePageInput): Promise<StagePageResult> {
  const c = (input.cursor as Cursor | null) ?? { table: 'enquiries', after: null }
  if (c.table === 'done')
    return { done: input.stage.done, total: input.stage.done, cursor: c, finished: true }
  const jobId = input.job.id
  const out = await withLegacy(async (r) => {
    let made = 0
    const counters: Record<string, number> = {}
    switch (c.table) {
      case 'enquiries': {
        const { rows, next } = await pageOf<LegacyEnquiryRow>(r, 'enquiries', c.after)
        const lines = await r.children<LegacyEnquiryLineRow>(
          'enquiry_lines',
          rows.map((e) => e.id)
        )
        for (const e of rows) {
          const m = mapLegacyEnquiry(
            e,
            lines.filter((l) => l.enquiryId === e.id)
          )
          await upsertCandidate({
            jobId,
            entity: 'enquiry',
            sourceSystem: SRC,
            sourceKey: legacyKey('enquiries', e.id),
            payload: json(m.payload),
            evidence: json({ sources: ['old_admin'], code: e.code }),
            confidence: m.confidence,
          })
          made += 1
        }
        counters.enquiriesFound = made
        return { made, counters, cursor: advance(ENQUIRY_ORDER, c, next) }
      }
      case 'rfqs': {
        type Rfq = {
          id: string
          code: string
          accountId: string
          subject: string | null
          status: string | null
          submittedAt: string | null
          createdAt: string
        }
        type RfqLine = {
          id: string
          rfqId: string
          productId: string
          requestedQty: number
          position: number
        }
        const { rows, next } = await pageOf<Rfq>(r, 'rfqs', c.after)
        const lines = await r.children<RfqLine>(
          'rfq_lines',
          rows.map((x) => x.id)
        )
        const skus = new Map(
          (await r.productSkus([...new Set(lines.map((l) => l.productId))])).map((p) => [p.id, p])
        )
        for (const q of rows) {
          const mine = lines.filter((l) => l.rfqId === q.id).sort((a, b) => a.position - b.position)
          const m = mapLegacyEnquiry(
            {
              id: q.id,
              code: q.code,
              title: q.subject ?? `Website RFQ ${q.code}`,
              bidNo: null,
              sourceRef: q.code,
              status: q.status,
              accountId: q.accountId,
              createdAt: q.submittedAt ?? q.createdAt,
            },
            mine.map((l) => ({
              id: l.id,
              enquiryId: q.id,
              position: l.position,
              description: skus.get(l.productId)?.title ?? 'Catalogue item',
              partNumber: skus.get(l.productId)?.sku ?? null,
              qty: String(l.requestedQty),
              unit: 'EA',
            }))
          )
          await upsertCandidate({
            jobId,
            entity: 'enquiry',
            sourceSystem: SRC,
            sourceKey: legacyKey('rfqs', q.id),
            payload: json(m.payload),
            evidence: json({ sources: ['old_admin'], code: q.code }),
            confidence: m.confidence,
          })
          made += 1
        }
        counters.enquiriesFound = made
        return { made, counters, cursor: advance(ENQUIRY_ORDER, c, next) }
      }
      case 'quotes': {
        const { rows, next } = await pageOf<LegacyQuoteRow>(r, 'quotes', c.after)
        const lines = await r.children<LegacyQuoteLineRow>(
          'quote_lines',
          rows.map((q) => q.id)
        )
        const observations: Prisma.ExternalNumberObservationCreateManyInput[] = []
        for (const q of rows) {
          const m = mapLegacyQuote(
            q,
            lines.filter((l) => l.quoteId === q.id)
          )
          const n = parseIndusQ(q.code)
          if (n)
            observations.push({
              sequenceKey: 'quotation',
              formatted: m?.payload.number ?? n.canonical,
              value: BigInt(n.value),
              source: 'legacy_admin',
              sourceRef: legacyKey('quotes', q.id),
              observedAt: q.sentAt ? new Date(q.sentAt) : new Date(),
            })
          if (!m) continue
          await upsertCandidate({
            jobId,
            entity: 'quotation',
            sourceSystem: SRC,
            sourceKey: legacyKey('quotes', q.id),
            payload: json(m.payload),
            evidence: json({ sources: ['old_admin'] }),
            confidence: m.confidence,
          })
          made += 1
        }
        if (observations.length)
          await opsDb.externalNumberObservation.createMany({
            data: observations,
            skipDuplicates: true,
          })
        counters.quotationsFound = made
        return { made, counters, cursor: advance(ENQUIRY_ORDER, c, next) }
      }
      case 'supplier_offers': {
        type Offer = {
          id: string
          enquiryId: string
          supplierId: string | null
          supplierName: string
          currency: string | null
          incoterm: string | null
          decimalConvention: string | null
          receivedAt: string
        }
        type OfferLine = {
          id: string
          offerId: string
          enquiryLineId: string | null
          position: number
          description: string
          unitPrice: string | null
          qty: string | null
          moq: string | null
          leadTimeDays: number | null
          sourceQuote: string | null
        }
        const { rows, next } = await pageOf<Offer>(r, 'supplier_offers', c.after)
        const lines = await r.children<OfferLine>(
          'supplier_offer_lines',
          rows.map((o) => o.id)
        )
        for (const o of rows)
          for (const l of lines.filter((x) => x.offerId === o.id && x.unitPrice)) {
            await upsertCandidate({
              jobId,
              entity: 'supplier_quote_line',
              sourceSystem: SRC,
              sourceKey: legacyKey('supplier_offer_lines', l.id),
              payload: json({
                supplierKey: o.supplierId ? legacyKey('suppliers', o.supplierId) : null,
                supplierName: o.supplierName,
                currency: o.currency,
                incoterm: o.incoterm,
                date: o.receivedAt,
                description: l.description,
                printed: l.sourceQuote ?? l.unitPrice,
                unitPrice: l.unitPrice,
                qty: l.qty,
                moq: l.moq,
                leadTimeDays: l.leadTimeDays,
                enquiryKey: legacyKey('enquiries', o.enquiryId),
                decimalConvention: o.decimalConvention,
              }),
              confidence: o.currency ? 'likely' : 'unsure',
            })
            made += 1
          }
        counters.pricesFound = made
        return { made, counters, cursor: advance(ENQUIRY_ORDER, c, next) }
      }
      case 'callback_leads': {
        const { rows, next } = await pageOf<LegacyCallbackRow>(r, 'callback_leads', c.after)
        for (const cb of rows) {
          const m = mapLegacyCallback(cb)
          await upsertCandidate({
            jobId,
            entity: 'callback',
            sourceSystem: SRC,
            sourceKey: legacyKey('callback_leads', cb.id),
            payload: json(m.payload),
            confidence: m.confidence,
          })
          made += 1
        }
        counters.callbacksFound = made
        return { made, counters, cursor: advance(ENQUIRY_ORDER, c, next) }
      }
      case 'counters': {
        const rows = await r.counters()
        await opsDb.importJob.update({
          where: { id: jobId },
          data: {
            counters: json({
              ...((
                await opsDb.importJob.findUniqueOrThrow({
                  where: { id: jobId },
                  select: { counters: true },
                })
              ).counters as object),
              legacyCounters: rows,
              legacyCountersNote: 'Counters are not trustworthy (06 §5.1); evidence is per record.',
            }),
          },
        })
        return { made: 0, counters, cursor: { table: 'done', after: null } as Cursor }
      }
      default:
        return { made: 0, counters, cursor: { table: 'done', after: null } as Cursor }
    }
  }, legacyOpts)
  if (!out)
    return {
      done: input.stage.done,
      total: input.stage.done,
      cursor: { table: 'done', after: null },
      finished: true,
    }
  return {
    done: input.stage.done + out.made,
    total: null,
    cursor: out.cursor,
    finished: out.cursor.table === 'done',
    counters: out.counters,
  }
}

/** Each legacy quote's PDF, copied once. The candidate's payload gets the stored file id. */
export async function legacyAttachmentsPage(input: StagePageInput): Promise<StagePageResult> {
  const c = (input.cursor as Cursor | null) ?? { table: 'quotes', after: null }
  if (c.table === 'done')
    return { done: input.stage.done, total: input.stage.done, cursor: c, finished: true }
  const out = await withLegacy(async (r) => {
    const { rows, next } = await pageOf<LegacyQuoteRow>(r, 'quotes', c.after)
    const withPdf = rows.filter((q) => q.pdfMediaId)
    const media = new Map((await r.media(withPdf.map((q) => q.pdfMediaId!))).map((m) => [m.id, m]))
    let copied = 0
    let missing = 0
    for (const q of withPdf) {
      const m = media.get(q.pdfMediaId!)
      if (!m) continue
      const res = await copyLegacyPdf(m)
      if ('fileId' in res) {
        copied += 1
        const cand = await opsDb.importCandidate.findFirst({
          where: {
            jobId: input.job.id,
            entity: 'quotation',
            sourceSystem: SRC,
            sourceKey: legacyKey('quotes', q.id),
          },
          select: { id: true, payload: true, status: true },
        })
        if (cand?.status === 'pending')
          await opsDb.importCandidate.update({
            where: { id: cand.id },
            data: { payload: json({ ...(cand.payload as object), documentFileId: res.fileId }) },
          })
      } else missing += 1
    }
    return {
      made: withPdf.length,
      copied,
      missing,
      cursor: next
        ? { table: 'quotes' as const, after: next }
        : ({ table: 'done', after: null } as Cursor),
    }
  }, legacyOpts)
  if (!out)
    return {
      done: input.stage.done,
      total: input.stage.done,
      cursor: { table: 'done', after: null },
      finished: true,
    }
  return {
    done: input.stage.done + out.made,
    total: null,
    cursor: out.cursor,
    finished: out.cursor.table === 'done',
    counters: { legacyPdfsCopied: out.copied, legacyPdfsMissing: out.missing },
  }
}

export const LEGACY_PARTS: { companies: StagePart; enquiries: StagePart; attachments: StagePart } =
  {
    companies: {
      name: 'old admin · companies',
      sources: ['legacy_admin'],
      run: legacyCompaniesPage,
    },
    enquiries: {
      name: 'old admin · enquiries',
      sources: ['legacy_admin'],
      run: legacyEnquiriesPage,
    },
    attachments: {
      name: 'old admin · quotation PDFs',
      sources: ['legacy_admin'],
      run: legacyAttachmentsPage,
    },
  }
