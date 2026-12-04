'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../../lib/define-action'
import { enterManualRate } from '../../../../../server/fx/manual-entry'
import { savePricingSettings } from '../../../../../server/settings/pricing-save'

/**
 * Board 215 actions (S34-T02), Owner only. Saving the page writes every changed row in one transaction with its
 * version check; a floor or hard-minimum change is written through to the margin_floor guardrail (the setting is
 * the source, the guardrail follows) so the two never disagree. Category margins live on the trade rows and must
 * sit between the hard minimum and 60%. A manual FX rate never replaces a rate already stored for that day.
 */
const PATH = '/settings/pricing'
const changed = z.object({ value: z.unknown(), version: z.number().int().min(0) })

export const savePricingSettingsAction = defineAction({
  name: 'settings.pricing.save',
  schema: z.object({
    pricing: changed.optional(),
    landed: changed.optional(),
    vat: changed.optional(),
    fx: changed.optional(),
    categories: z
      .array(z.object({ tradeId: z.uuid(), pct: z.number().min(0).max(100) }))
      .max(200)
      .optional(),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    const out = await savePricingSettings(input, ctx.user)
    revalidatePath(PATH)
    revalidatePath('/settings')
    return out
  },
})

export const addManualFxRateAction = defineAction({
  name: 'settings.fx.manual_rate',
  schema: z.object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    rateDate: z.iso.date(),
    printedRate: z.string().regex(/^\d+(\.\d+)?$/, 'Use a number such as 3.6725.'),
    quoteUnit: z.union([z.literal(1), z.literal(100), z.literal(1000)]),
    note: z.string().trim().min(3, 'Say where the rate comes from.').max(300),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    const r = await enterManualRate(input, ctx.user.id)
    if (!r.ok) throw new SafeError(r.error)
    revalidatePath(PATH)
    return { rateId: r.rateId, aedPerUnit: r.aedPerUnit }
  },
})
