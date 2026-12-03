'use server'

import { z } from 'zod'
import { exportQuotationsCsv, QUOTATION_VIEWS } from '../../../../data/quotations'
import { defineAction } from '../../../../lib/define-action'

/** Board 160 Export (S23-T04): the visible view as CSV, with where each probability comes from. Reads only. */
export const exportQuotationsAction = defineAction({
  name: 'quotations.export',
  schema: z.object({
    view: z.enum(QUOTATION_VIEWS),
    imported: z.enum(['1']).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i) => ({
    csv: await exportQuotationsCsv({
      view: i.view,
      ...(i.imported ? { imported: i.imported } : {}),
    }),
  }),
})
