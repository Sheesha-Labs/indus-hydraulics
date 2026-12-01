'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../lib/define-action'
import { SafeError } from '../../lib/safe-message'
import { enterManualRate } from '../../server/fx/manual-entry'

/**
 * Enter an exchange rate by hand (S15-T02, Owner only): the Central Bank's printed rate for a date when the
 * automatic fetch did not store it (a failed day, a JPY row with no unit). Stored as source 'manual' with who and
 * why; the sanity checks still run; a stored rate is never replaced. Reached from the board 146 panel's stale note.
 */
const schema = z.object({
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code.')
    .refine((c) => c !== 'AED', 'AED needs no rate.'),
  rateDate: z.iso.date('Use a date.'),
  printedRate: z.string().regex(/^\d+(\.\d{1,10})?$/, 'Type the rate as printed, e.g. 3.6725.'),
  quoteUnit: z.union([z.literal(1), z.literal(100), z.literal(1000)]),
  note: z.string().trim().min(5, 'Say where the rate came from.').max(300),
  sourceUrl: z
    .url({ protocol: /^https$/ })
    .optional()
    .nullable(),
  enquiryRef: z.string().optional(),
})

export const enterFxRateAction = defineAction({
  name: 'fx.enter_rate',
  schema,
  roles: ['owner'],
  handler: async (input, ctx) => {
    const r = await enterManualRate(
      {
        currency: input.currency,
        rateDate: input.rateDate,
        printedRate: input.printedRate,
        quoteUnit: input.quoteUnit,
        note: input.note,
        sourceUrl: input.sourceUrl ?? null,
      },
      ctx.user.id
    )
    if (!r.ok) throw new SafeError(r.error)
    if (input.enquiryRef) revalidatePath(`/enquiries/${input.enquiryRef}/compare`, 'layout')
    return { rateId: r.rateId, aedPerUnit: r.aedPerUnit }
  },
})
