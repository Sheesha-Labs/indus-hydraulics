'use server'

import { revalidatePath } from 'next/cache'
// Registers every Assistant action, so #19 (pricing, price guard) is found when it is requested from here.
import '../../../../../../server/assistant/actions'
import { z } from 'zod'
import { compare } from '@indus/ops-core'
import { defineAction } from '../../../../../../lib/define-action'
import { SafeError } from '../../../../../../lib/safe-message'
import { afterPricing } from '../../../../../../server/pricing/after'
import { pricingSettings } from '../../../../../../server/pricing/inputs'
import { requestJudgement } from '../../../../../../server/pricing/judgement'
import {
  enquiryIdOf,
  priceQuotation,
  type PricingChange,
} from '../../../../../../server/pricing/price-quotation'

/**
 * Board 154 (S17-T02). Pricing commits client prices: every action is the Owner's (a Helper reads a masked view).
 * Each change reprices the whole draft in one transaction against the version the page showed; then the price
 * guard runs and #19 is asked when the lines below the floor change.
 */
const ref = z.string().min(1).max(40)
const pctString = z
  .string()
  .trim()
  .regex(/^\d{1,2}(\.\d{1,2})?$/, 'Use a margin such as 18 or 12.5.')
const money = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Use a price such as 3231.71.')

async function apply(
  enquiryRef: string,
  user: { id: string },
  change: PricingChange | undefined,
  version: number | undefined
) {
  const enquiryId = await enquiryIdOf(enquiryRef)
  const r = await priceQuotation(enquiryId, user, {
    ...(change ? { change } : {}),
    ...(version !== undefined ? { expectedVersion: version } : {}),
  })
  await afterPricing(enquiryId, r)
  revalidatePath(`/enquiries/${enquiryRef}/pricing`)
  revalidatePath(`/enquiries/${enquiryRef}/quotation`)
  revalidatePath(`/enquiries/${enquiryRef}`, 'layout')
  return { version: r.version, belowFloor: r.belowFloor }
}

export const buildQuotationAction = defineAction({
  name: 'pricing.build',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner'],
  handler: async (i, ctx) => apply(i.enquiryRef, ctx.user, undefined, undefined),
})

export const setGlobalMarginAction = defineAction({
  name: 'pricing.set_global_margin',
  schema: z.object({ enquiryRef: ref, version: z.number().int().min(0), pct: pctString }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const s = await pricingSettings()
    if (compare(i.pct, String(s.defaults.hardMinPct)) < 0)
      throw new SafeError(
        `The slider stops at the ${s.defaults.hardMinPct}% minimum; set a line by hand below it.`
      )
    // A quotation-wide setting: the latest drag wins (the Owner alone prices), so no version guard.
    return apply(i.enquiryRef, ctx.user, { kind: 'global', pct: i.pct }, undefined)
  },
})

export const setLineMarginAction = defineAction({
  name: 'pricing.set_line_margin',
  schema: z.object({
    enquiryRef: ref,
    version: z.number().int().min(0),
    enquiryLineId: z.uuid(),
    /** Empty: back to the suggestion or the slider. */
    pct: pctString.or(z.literal('')),
  }),
  roles: ['owner'],
  handler: async (i, ctx) =>
    apply(
      i.enquiryRef,
      ctx.user,
      { kind: 'line_margin', enquiryLineId: i.enquiryLineId, pct: i.pct === '' ? null : i.pct },
      i.version
    ),
})

export const setLineRateAction = defineAction({
  name: 'pricing.set_line_rate',
  schema: z.object({
    enquiryRef: ref,
    version: z.number().int().min(0),
    enquiryLineId: z.uuid(),
    rate: money,
  }),
  roles: ['owner'],
  handler: async (i, ctx) =>
    apply(
      i.enquiryRef,
      ctx.user,
      { kind: 'line_rate', enquiryLineId: i.enquiryLineId, rate: i.rate },
      i.version
    ),
})

export const setRoundingAction = defineAction({
  name: 'pricing.set_rounding',
  schema: z.object({
    enquiryRef: ref,
    version: z.number().int().min(0),
    choice: z.enum(['settings', 'up5', 'up10', 'none']),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const s = await pricingSettings()
    const rule =
      i.choice === 'settings'
        ? s.aedRule
        : i.choice === 'up5'
          ? { step: 5 }
          : i.choice === 'up10'
            ? { step: 10 }
            : null
    return apply(i.enquiryRef, ctx.user, { kind: 'rounding', rule }, undefined)
  },
})

export const setQuotationCurrencyAction = defineAction({
  name: 'pricing.set_currency',
  schema: z.object({
    enquiryRef: ref,
    version: z.number().int().min(0),
    currency: z.string().regex(/^[A-Z]{3}$/),
  }),
  roles: ['owner'],
  handler: async (i, ctx) =>
    apply(i.enquiryRef, ctx.user, { kind: 'currency', currency: i.currency }, undefined),
})

/** Board 107: ask for a judgement call on this quotation (a line below the floor, a discount, a target, credit, an alternative). */
export const requestJudgementAction = defineAction({
  name: 'pricing.request_judgement',
  schema: z
    .object({
      enquiryRef: ref,
      quotationId: z.uuid(),
      kind: z.enum([
        'below_floor_line',
        'price_ambiguity',
        'client_target_price',
        'credit_terms',
        'alternative_make',
      ]),
      enquiryLineId: z.uuid().nullable(),
      value: z.string().trim().max(20).optional(),
      note: z.string().trim().max(400).optional(),
    })
    .refine(
      (v) =>
        !['below_floor_line', 'client_target_price', 'alternative_make'].includes(v.kind) ||
        v.enquiryLineId,
      { message: 'Choose the line.', path: ['enquiryLineId'] }
    ),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await requestJudgement({
      quotationId: i.quotationId,
      enquiryId: await enquiryIdOf(i.enquiryRef),
      kind: i.kind,
      enquiryLineId: i.enquiryLineId,
      hint: {
        ...(i.value ? { value: i.value } : {}),
        ...(i.note ? { note: i.note } : {}),
      },
      by: ctx.user,
    })
    revalidatePath(`/enquiries/${i.enquiryRef}/pricing`)
    return null
  },
})
