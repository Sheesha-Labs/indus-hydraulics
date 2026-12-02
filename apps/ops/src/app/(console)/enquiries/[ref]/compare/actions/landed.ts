'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { acceptMarketLevel } from '../../../../../../server/quotes/coverage'
import {
  clearLandedOverride,
  overrideLandedComponent,
  setLineHsCode,
  upsertFreightRateCard,
} from '../../../../../../server/quotes/landed'

/**
 * Board 149 and 151 writes (S16-T03): a component override with a reason, clearing it, a forwarder rate card, an
 * HS code with its duty rate, and "Accept (market moved)". Each recomputes what it touches; a Helper may do these
 * (sourcing data, no margin).
 */
const ref = z.string().min(1).max(40)
const KINDS = [
  'freight',
  'insurance',
  'duty',
  'bank_charges',
  'inspection',
  'packing',
  'other',
] as const
const amount = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,4})?$/, 'An amount in AED, like 612 or 612.50.')

function refresh(enquiryRef: string) {
  revalidatePath(`/enquiries/${enquiryRef}/compare`)
}

export const overrideComponentAction = defineAction({
  name: 'compare.override_landed',
  schema: z.object({
    enquiryRef: ref,
    landedCostId: z.uuid(),
    kind: z.enum(KINDS),
    amountAed: amount,
    reason: z.string().trim().min(3, 'Say why, in a few words.').max(200),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await overrideLandedComponent(i, { id: ctx.user.id, initials: ctx.user.initials })
    refresh(i.enquiryRef)
    return null
  },
})

export const clearOverrideAction = defineAction({
  name: 'compare.clear_landed_override',
  schema: z.object({ enquiryRef: ref, landedCostId: z.uuid(), kind: z.enum(KINDS) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await clearLandedOverride(i, { id: ctx.user.id, initials: ctx.user.initials })
    refresh(i.enquiryRef)
    return null
  },
})

export const addRateCardAction = defineAction({
  name: 'compare.add_rate_card',
  schema: z.object({
    enquiryRef: ref,
    enquiryId: z.uuid(),
    forwarderId: z.uuid('Choose the forwarder.'),
    origin: z.string().trim().min(2, 'Where from?').max(80),
    destination: z.string().trim().min(2, 'Where to?').max(80),
    mode: z.enum(['sea_lcl', 'sea_fcl', 'air_consolidation', 'air_express', 'road', 'courier']),
    ratePerKg: amount.optional().or(z.literal('')),
    ratePerCbm: amount.optional().or(z.literal('')),
    minCharge: amount.optional().or(z.literal('')),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{3}$/, 'A currency code, like AED.'),
    validFrom: z.iso.date().optional().or(z.literal('')),
    validTo: z.iso.date().optional().or(z.literal('')),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await upsertFreightRateCard(
      {
        enquiryId: i.enquiryId,
        forwarderId: i.forwarderId,
        origin: i.origin,
        destination: i.destination,
        mode: i.mode,
        ratePerKg: i.ratePerKg || null,
        ratePerCbm: i.ratePerCbm || null,
        minCharge: i.minCharge || null,
        currency: i.currency,
        validFrom: i.validFrom || null,
        validTo: i.validTo || null,
      },
      { id: ctx.user.id, initials: ctx.user.initials }
    )
    refresh(i.enquiryRef)
    return null
  },
})

export const setHsCodeAction = defineAction({
  name: 'compare.set_hs_code',
  schema: z.object({
    enquiryRef: ref,
    enquiryLineId: z.uuid(),
    code: z
      .string()
      .trim()
      .regex(/^\d{4}(\.\d{2}){0,3}$/, 'Use an HS code like 8481.80.'),
    dutyPct: z
      .string()
      .trim()
      .regex(/^\d{1,3}(\.\d{1,2})?$/, 'A duty rate in percent, like 5.'),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await setLineHsCode(
      { enquiryLineId: i.enquiryLineId, code: i.code, dutyPct: i.dutyPct },
      { id: ctx.user.id, initials: ctx.user.initials }
    )
    refresh(i.enquiryRef)
    return null
  },
})

export const acceptMarketLevelAction = defineAction({
  name: 'compare.accept_market_level',
  schema: z.object({
    enquiryRef: ref,
    enquiryLineId: z.uuid(),
    reason: z.string().trim().min(3, 'Say why, in a few words.').max(200),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await acceptMarketLevel(
      { enquiryLineId: i.enquiryLineId, reason: i.reason },
      { id: ctx.user.id }
    )
    refresh(i.enquiryRef)
    return null
  },
})
