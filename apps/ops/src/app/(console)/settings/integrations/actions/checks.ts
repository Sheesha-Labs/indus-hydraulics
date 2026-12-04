'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../../lib/define-action'
import { backfillFromMonthlyPdf } from '../../../../../server/fx/backfill-monthly'
import { checkAnthropic, requestFxFetch } from '../../../../../server/integrations/checks'

/** Board 218 checks (S34-T05): Owner or Helper; neither spends model tokens nor shows a key. */
export const fetchFxNowAction = defineAction({
  name: 'settings.integrations.fx_fetch',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async () => {
    if (!(await requestFxFetch())) throw new SafeError('The fetch could not be queued; try again.')
    return { queued: true }
  },
})

export const checkAnthropicAction = defineAction({
  name: 'settings.integrations.anthropic_check',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async () => {
    const r = await checkAnthropic()
    revalidatePath('/settings/integrations')
    return r
  },
})

/**
 * Board 218 · FX source: back-fill from the Central Bank's monthly rates PDF (S15-T02's backfillFromMonthlyPdf),
 * for days the daily fetch could not store. Owner only. Every day's rows go through the same sanity checks; a stored
 * rate is never replaced. The PDF is read in memory and not kept.
 */
export const backfillFxMonthlyAction = defineAction({
  name: 'settings.integrations.fx_backfill',
  schema: z.object({
    file: z
      .instanceof(File)
      .refine((f) => f.size > 0 && f.size <= 3.5 * 1024 * 1024, 'Choose a PDF under 3.5 MB.')
      .refine((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf', 'Choose a PDF.'),
  }),
  roles: ['owner'],
  handler: async (input) => {
    const r = await backfillFromMonthlyPdf(new Uint8Array(await input.file.arrayBuffer()))
    if ('error' in r) throw new SafeError(r.error)
    revalidatePath('/settings/integrations')
    return r
  },
})
