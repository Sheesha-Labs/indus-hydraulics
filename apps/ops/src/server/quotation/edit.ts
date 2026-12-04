import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import type { TermsDiffer } from './document'

/**
 * The Quotation tab's own fields (S17-T03, board 156): header (validity, the client's reference, Incoterm and
 * place), the optional "VAT 5% extra" line, the terms preset and this quotation's own wording of a clause, the
 * stamp choice. Prices, VAT treatment and line states go through priceQuotation (totals are recomputed there).
 * Each change is the Owner's, against the version the page showed, and moves the version so a send card built on
 * the old quotation goes stale.
 */
type Patch = Prisma.QuotationUpdateInput

async function editQuotation(
  quotationId: string,
  version: number,
  by: { id: string },
  field: string,
  patch: (q: { termsDiffer: unknown }) => Patch,
  before: (q: Record<string, unknown>) => unknown,
  after: unknown
): Promise<{ version: number }> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const q = await tx.quotation.findUniqueOrThrow({
      where: { id: quotationId },
      select: {
        status: true,
        version: true,
        enquiryId: true,
        termsDiffer: true,
        validityDays: true,
        clientRef: true,
        incoterm: true,
        incotermPlace: true,
        vatNoteLine: true,
        termsPresetId: true,
        stampMode: true,
      },
    })
    if (q.status !== 'draft' && q.status !== 'awaiting_approval')
      throw new SafeError('This quotation has been approved; changes go in a revision.')
    if (q.version !== version)
      throw new SafeError('This quotation changed while you were editing; the page has the latest.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: q.enquiryId,
        subjectType: 'quotation',
        subjectId: quotationId,
        changes: [
          { field, before: before(q), after, kind: field.startsWith('terms') ? 'terms' : 'other' },
        ],
      },
      (t) =>
        t.quotation.update({
          where: { id: quotationId },
          data: { ...patch(q), version: { increment: 1 } },
        })
    )
    return { version: version + 1 }
  }, TX_OPTIONS)
}

export function updateQuotationHeader(
  quotationId: string,
  version: number,
  by: { id: string },
  h: {
    validityDays: number
    clientRef: string | null
    incoterm: string | null
    incotermPlace: string | null
  }
) {
  return editQuotation(
    quotationId,
    version,
    by,
    'header',
    () => ({ ...h, validUntil: null }),
    (q) => ({
      validityDays: q.validityDays,
      clientRef: q.clientRef,
      incoterm: q.incoterm,
      incotermPlace: q.incotermPlace,
    }),
    h
  )
}

export function setVatNoteLine(
  quotationId: string,
  version: number,
  by: { id: string },
  on: boolean
) {
  return editQuotation(
    quotationId,
    version,
    by,
    'vatNoteLine',
    () => ({ vatNoteLine: on }),
    (q) => q.vatNoteLine,
    on
  )
}

export function setTermsPreset(
  quotationId: string,
  version: number,
  by: { id: string },
  presetId: string
) {
  return editQuotation(
    quotationId,
    version,
    by,
    'termsPreset',
    () => ({ termsPreset: { connect: { id: presetId } } }),
    (q) => q.termsPresetId,
    presetId
  )
}

/** This quotation's own wording of one clause (null returns it to the preset's). */
export function overrideTerm(
  quotationId: string,
  version: number,
  by: { id: string },
  code: string,
  text: string | null
) {
  return editQuotation(
    quotationId,
    version,
    by,
    `terms.${code}`,
    (q) => {
      const d = (q.termsDiffer ?? {}) as TermsDiffer
      const overrides = { ...(d.overrides ?? {}) }
      if (text === null) delete overrides[code]
      else overrides[code] = text
      return { termsDiffer: { ...d, overrides } as unknown as Prisma.InputJsonValue }
    },
    (q) => ((q.termsDiffer ?? {}) as TermsDiffer).overrides?.[code] ?? null,
    text
  )
}

/** "Make without stamp" (161), or back to the stamp. */
export function setStampMode(
  quotationId: string,
  version: number,
  by: { id: string },
  mode: 'stamp' | 'no_stamp'
) {
  return editQuotation(
    quotationId,
    version,
    by,
    'stampMode',
    () => ({ stampMode: mode }),
    (q) => q.stampMode,
    mode
  )
}

/** Board 161 "Shorten our validity to <date>": the quotation is valid until the first supplier price lapses. */
export function shortenQuotationValidity(
  quotationId: string,
  version: number,
  by: { id: string },
  until: string,
  now = new Date()
) {
  const days = Math.max(
    1,
    Math.ceil((Date.parse(`${until}T00:00:00Z`) - now.getTime()) / 86_400_000)
  )
  return editQuotation(
    quotationId,
    version,
    by,
    'validity',
    () => ({ validityDays: days, validityMode: 'shortened' }),
    (q) => q.validityDays,
    days
  )
}

/** Board 161 "Send as is · Risk noted": supplier prices lapse before ours and the Owner accepts it. */
export function ackValidityRisk(quotationId: string, version: number, by: { id: string }) {
  return editQuotation(
    quotationId,
    version,
    by,
    'validityRiskAck',
    () => ({ validityRiskAckAt: new Date(), validityRiskAckById: by.id }),
    () => null,
    'risk noted'
  )
}

/** "Send although the client is on credit hold" (Owner). */
export function ackCreditHold(quotationId: string, version: number, by: { id: string }) {
  return editQuotation(
    quotationId,
    version,
    by,
    'creditHoldAck',
    () => ({ creditHoldAckAt: new Date(), creditHoldAckById: by.id }),
    () => null,
    'acknowledged'
  )
}
