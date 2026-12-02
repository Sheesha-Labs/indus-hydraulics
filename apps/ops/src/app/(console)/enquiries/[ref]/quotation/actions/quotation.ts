'use server'

import { revalidatePath } from 'next/cache'
import '../../../../../../server/assistant/actions'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { afterPricing } from '../../../../../../server/pricing/after'
import {
  enquiryIdOf,
  priceQuotation,
  type PricingChange,
} from '../../../../../../server/pricing/price-quotation'
import {
  ackCreditHold,
  ackValidityRisk,
  overrideTerm,
  setStampMode,
  shortenQuotationValidity,
  setTermsPreset,
  setVatNoteLine,
  updateQuotationHeader,
} from '../../../../../../server/quotation/edit'
import { requestQuotationSend } from '../../../../../../server/quotation/request-send'
import { resendFailedQuotation } from '../../../../../../server/quotation/send'
import { fillClientPriceSchedule } from '../../../../../../server/quotation/price-schedule'

/**
 * Board 156 (S17-T03). The quotation is the Owner's: every action here is Owner-only (a Helper sees the A4 only).
 * VAT treatment, a line's VAT in mixed mode and a line's "Not quoted" go through priceQuotation so the totals are
 * recomputed; the header, the VAT line, terms and the stamp are the quotation's own fields.
 */
const ref = z.string().min(1).max(40)
const version = z.number().int().min(0)

function refresh(enquiryRef: string) {
  revalidatePath(`/enquiries/${enquiryRef}/quotation`)
  revalidatePath(`/enquiries/${enquiryRef}/pricing`)
  revalidatePath(`/enquiries/${enquiryRef}`, 'layout')
}

async function reprice(enquiryRef: string, by: { id: string }, change: PricingChange, _v: number) {
  const enquiryId = await enquiryIdOf(enquiryRef)
  // The Owner's own draft: each change applies to the latest (two quick clicks never refuse each other). A send
  // card built on an older version still goes stale.
  const r = await priceQuotation(enquiryId, by, { change })
  await afterPricing(enquiryId, r)
  refresh(enquiryRef)
  return { version: r.version }
}

export const setQuotationVatAction = defineAction({
  name: 'quotation.set_vat',
  schema: z.object({
    enquiryRef: ref,
    version,
    treatment: z.enum(['export_zero_rated', 'local_standard', 'mixed']),
  }),
  roles: ['owner'],
  handler: async (i, ctx) =>
    reprice(i.enquiryRef, ctx.user, { kind: 'vat', treatment: i.treatment }, i.version),
})

export const setLineVatAction = defineAction({
  name: 'quotation.set_line_vat',
  schema: z.object({
    enquiryRef: ref,
    version,
    enquiryLineId: z.uuid(),
    vat: z.enum(['export_zero_rated', 'local_standard']),
  }),
  roles: ['owner'],
  handler: async (i, ctx) =>
    reprice(
      i.enquiryRef,
      ctx.user,
      { kind: 'line_vat', enquiryLineId: i.enquiryLineId, vat: i.vat },
      i.version
    ),
})

export const setLineNotQuotedAction = defineAction({
  name: 'quotation.set_line_not_quoted',
  schema: z.object({
    enquiryRef: ref,
    version,
    enquiryLineId: z.uuid(),
    /** null quotes the line again. */
    reason: z.string().trim().min(3, 'Say why the line is not quoted.').max(160).nullable(),
  }),
  roles: ['owner'],
  handler: async (i, ctx) =>
    reprice(
      i.enquiryRef,
      ctx.user,
      {
        kind: 'line_status',
        enquiryLineId: i.enquiryLineId,
        status: i.reason === null ? 'priced' : 'not_quoted',
        reason: i.reason,
      },
      i.version
    ),
})

export const updateQuotationHeaderAction = defineAction({
  name: 'quotation.update_header',
  schema: z.object({
    enquiryRef: ref,
    quotationId: z.uuid(),
    version,
    validityDays: z.coerce.number().int().min(1, 'Use at least one day.').max(365),
    clientRef: z.string().trim().max(80),
    incoterm: z.string().trim().max(12),
    incotermPlace: z.string().trim().max(80),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await updateQuotationHeader(i.quotationId, i.version, ctx.user, {
      validityDays: i.validityDays,
      clientRef: i.clientRef || null,
      incoterm: i.incoterm.toUpperCase() || null,
      incotermPlace: i.incotermPlace || null,
    })
    refresh(i.enquiryRef)
    return r
  },
})

export const setVatNoteLineAction = defineAction({
  name: 'quotation.set_vat_note_line',
  schema: z.object({ enquiryRef: ref, quotationId: z.uuid(), version, on: z.boolean() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await setVatNoteLine(i.quotationId, i.version, ctx.user, i.on)
    refresh(i.enquiryRef)
    return r
  },
})

export const setTermsPresetAction = defineAction({
  name: 'quotation.set_terms_preset',
  schema: z.object({ enquiryRef: ref, quotationId: z.uuid(), version, presetId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await setTermsPreset(i.quotationId, i.version, ctx.user, i.presetId)
    refresh(i.enquiryRef)
    return r
  },
})

export const overrideTermAction = defineAction({
  name: 'quotation.override_term',
  schema: z.object({
    enquiryRef: ref,
    quotationId: z.uuid(),
    version,
    code: z.string().min(1).max(60),
    text: z.string().trim().min(3, 'Write the clause as it should print.').max(600).nullable(),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await overrideTerm(i.quotationId, i.version, ctx.user, i.code, i.text)
    refresh(i.enquiryRef)
    return r
  },
})

export const setStampModeAction = defineAction({
  name: 'quotation.set_stamp_mode',
  schema: z.object({
    enquiryRef: ref,
    quotationId: z.uuid(),
    version,
    mode: z.enum(['stamp', 'no_stamp']),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await setStampMode(i.quotationId, i.version, ctx.user, i.mode)
    refresh(i.enquiryRef)
    return r
  },
})

export const requestSendAction = defineAction({
  name: 'quotation.request_send',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await requestQuotationSend(await enquiryIdOf(i.enquiryRef), ctx.user)
    refresh(i.enquiryRef)
    return r
  },
})

export const quotationStateAction = defineAction({
  name: 'quotation.state_recovery',
  schema: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('validity'),
      enquiryRef: ref,
      quotationId: z.uuid(),
      version,
      shortenTo: z.iso.date(),
    }),
    z.object({ kind: z.literal('risk_noted'), enquiryRef: ref, quotationId: z.uuid(), version }),
    z.object({ kind: z.literal('ack_credit'), enquiryRef: ref, quotationId: z.uuid(), version }),
    z.object({ kind: z.literal('resend'), enquiryRef: ref, outboundId: z.uuid() }),
  ]),
  roles: ['owner'],
  handler: async (i, ctx) => {
    if (i.kind === 'validity')
      await shortenQuotationValidity(i.quotationId, i.version, ctx.user, i.shortenTo)
    else if (i.kind === 'risk_noted') await ackValidityRisk(i.quotationId, i.version, ctx.user)
    else if (i.kind === 'ack_credit') await ackCreditHold(i.quotationId, i.version, ctx.user)
    else await resendFailedQuotation(i.outboundId, ctx.user)
    refresh(i.enquiryRef)
    return null
  },
})

export const fillPriceScheduleAction = defineAction({
  name: 'quotation.fill_price_schedule',
  schema: z.object({ enquiryRef: ref, quotationId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await fillClientPriceSchedule(i.quotationId, ctx.user)
    refresh(i.enquiryRef)
    return { written: r.written, skipped: r.skipped.length }
  },
})
