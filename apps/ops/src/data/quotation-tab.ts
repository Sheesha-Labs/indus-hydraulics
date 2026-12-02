import 'server-only'
import { paginate, type DocumentData, type Letterhead } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { quotationDocument, type TermsDiffer } from '../server/quotation/document'
import { openSendCard } from '../server/quotation/request-send'
import { quotationStates, type QuotationState } from '../server/quotation/states'

/**
 * Board 156 · Quotation tab (S17-T03, T5): the A4 in the Estimate layout on the well, and beside it what the Owner
 * sets per quotation: VAT treatment (export zero-rated, local 5%, mixed per line), the optional VAT line, the
 * header (number or "next free", validity, the client's reference, currency and Incoterm), the lines without a
 * price (Price to follow; Not quoted with its reason), the terms preset with this quotation's own wording and any
 * clause that differs from the client's RFQ, and the accepted deviations. The A4 is client-facing content only, so
 * a Helper sees it; the side panel is the Owner's.
 */
export interface QuotationTabView {
  enquiryRef: string
  quotationId: string
  version: number
  status: string
  data: DocumentData
  pageCount: number
  letterhead: Letterhead
  fileName: string
  /** S17-T07: the states that stop or change this quotation, most severe first (Owner only). */
  states: QuotationState[]
  /** The open #20 card, if any (S17-T04). */
  sendCard: { state: string; stale: boolean } | null
  side: {
    vat: 'export_zero_rated' | 'local_standard' | 'mixed'
    vatNoteLine: boolean
    vatWording: string
    number: string
    seeded: boolean
    validityDays: number
    clientRef: string
    incoterm: string
    incotermPlace: string
    currency: string
    unpriced: {
      enquiryLineId: string
      no: number
      description: string
      status: 'price_to_follow' | 'not_quoted'
      text: string
      reason: string | null
    }[]
    mixedLines: { enquiryLineId: string; no: number; description: string; local: boolean }[]
    presets: { value: string; label: string }[]
    presetId: string | null
    terms: { code: string; label: string; text: string; overridden: boolean; locked: boolean }[]
    differs: string[]
    deviations: number
    /** Board 161 card 3: the client's own price schedule to fill and attach. */
    priceSchedule: {
      fileName: string
      sheet: string
      rows: number
      filledName: string | null
      skipped: string[]
    } | null
    bankConfirmed: boolean
    stampOnFile: boolean
    stampMode: 'stamp' | 'no_stamp'
  } | null
}

export async function getQuotationTab(
  ref: string,
  user: Pick<OpsUser, 'role'>
): Promise<QuotationTabView | null | 'none'> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      quotations: {
        where: { status: { notIn: ['cancelled', 'superseded'] } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          version: true,
          status: true,
          number: true,
          vatTreatment: true,
          vatNoteLine: true,
          validityDays: true,
          clientRef: true,
          incoterm: true,
          incotermPlace: true,
          currency: true,
          termsPresetId: true,
          stampMode: true,
          termsDiffer: true,
          lines: {
            orderBy: { position: 'asc' },
            select: {
              enquiryLineId: true,
              lineNo: true,
              description: true,
              status: true,
              notQuotedReason: true,
              expectedBy: true,
              vatTreatment: true,
            },
          },
        },
      },
    },
  })
  if (!e) return null
  const q = e.quotations[0]
  if (!q) return 'none'
  const doc = await quotationDocument(q.id)
  const fileName = `${(doc.numberShown ?? 'INDUS-Q-draft').split(' ')[0]!.replace(/\//g, '-')}.pdf`
  const base = {
    enquiryRef: ref,
    quotationId: q.id,
    version: q.version,
    status: q.status,
    data: doc.data,
    pageCount: paginate(doc.data).length,
    letterhead: doc.letterhead,
    fileName,
    sendCard: await openSendCard(e.id).then((c) =>
      c ? { state: c.state, stale: !!c.staleAt } : null
    ),
  }
  if (user.role !== 'owner') return { ...base, states: [], side: null }
  const [presets, deviations, vat] = [
    await opsDb.termsPreset.findMany({
      where: { archivedAt: null },
      orderBy: { position: 'asc' },
      select: { id: true, name: true },
    }),
    await opsDb.deviation.count({ where: { enquiryLine: { enquiryId: e.id }, status: 'accepted' } }),
    await opsDb.settingsEntry.findUnique({ where: { key: 'vat' }, select: { value: true } }),
  ]
  const states = await quotationStates(q.id, doc)
  return {
    ...base,
    states,
    side: {
      vat: q.vatTreatment,
      vatNoteLine: q.vatNoteLine,
      vatWording: (vat?.value as { localWording?: string } | null)?.localWording ?? 'VAT 5% extra as per UAE law',
      number: doc.numberShown ?? 'INDUS/Q · not numbered yet',
      seeded: doc.seeded,
      validityDays: q.validityDays,
      clientRef: q.clientRef ?? '',
      incoterm: q.incoterm ?? '',
      incotermPlace: q.incotermPlace ?? '',
      currency: q.currency,
      unpriced: q.lines
        .filter((l) => l.status !== 'priced')
        .map((l) => ({
          enquiryLineId: l.enquiryLineId!,
          no: l.lineNo,
          description: l.description,
          status: l.status as 'price_to_follow' | 'not_quoted',
          text:
            l.status === 'not_quoted'
              ? 'Not quoted'
              : `Price to follow${l.expectedBy ? ` · expected by ${l.expectedBy.toISOString().slice(0, 10)}` : ''}`,
          reason: l.notQuotedReason,
        })),
      mixedLines: q.lines
        .filter((l) => l.status === 'priced')
        .map((l) => ({
          enquiryLineId: l.enquiryLineId!,
          no: l.lineNo,
          description: l.description,
          local: l.vatTreatment === 'local_standard',
        })),
      presets: presets.map((p) => ({ value: p.id, label: p.name })),
      presetId: doc.terms.presetId,
      terms: doc.terms.terms.map((t) => ({
        code: t.code,
        label: t.label,
        text: t.text,
        overridden: t.overridden,
        locked: t.locked,
      })),
      differs: doc.terms.differs,
      deviations,
      priceSchedule: (() => {
        const p = ((q.termsDiffer ?? {}) as TermsDiffer).priceSchedule
        return p
          ? {
              fileName: p.fileName,
              sheet: p.sheet,
              rows: p.rows,
              filledName: p.filledName ?? null,
              skipped: (p.skipped ?? []).map((x) => `${x.cell} ${x.why}`),
            }
          : null
      })(),
      bankConfirmed: doc.bankConfirmed,
      stampOnFile: doc.stampOnFile,
      stampMode: q.stampMode === 'no_stamp' ? 'no_stamp' : 'stamp',
    },
  }
}
