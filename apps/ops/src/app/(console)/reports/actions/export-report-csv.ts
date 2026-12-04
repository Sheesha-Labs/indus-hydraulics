'use server'

import { EXPORT_MAX_BYTES, OVERDUE_TYPES } from '@indus/ops-core'
import { z } from 'zod'
import { exportReport } from '../../../../data/reports/export'
import { writeAudit } from '../../../../lib/audit'
import { defineAction, SafeError } from '../../../../lib/define-action'

const LABEL = {
  overdue: 'Overdue work',
  winloss: 'Win and loss',
  pipeline: 'Pipeline and margin',
} as const

/**
 * Report Export (S33-T05): the report's rows as CSV through a server action (no API route), the same filters as the
 * page, no pagination. A Helper without margins gets no sensitive column at all. Every export writes an activity
 * event; a file over 5 MB is refused with a request to narrow the filter.
 */
export const exportReportCsvAction = defineAction({
  name: 'reports.export',
  schema: z.discriminatedUnion('report', [
    z.object({
      report: z.literal('overdue'),
      scope: z.enum(['everyone', 'me']),
      type: z.enum(OVERDUE_TYPES).optional(),
    }),
    z.object({ report: z.literal('winloss'), period: z.enum(['quarter', '6m', '12m']) }),
    z.object({ report: z.literal('pipeline'), owner: z.enum(['all', 'owner', 'helper']) }),
  ]),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const r = await exportReport(input, ctx.user)
    if (Buffer.byteLength(r.csv, 'utf8') > EXPORT_MAX_BYTES)
      throw new SafeError('That export is over 5 MB. Narrow the filter and export again.')
    const note = `Exported ${LABEL[input.report]} CSV (${r.rows} rows, ${r.masked ? 'masked' : 'full'})`
    await ctx.withTx((tx) =>
      writeAudit(tx, ctx.user.id, {
        subjectType: 'user',
        subjectId: ctx.user.id,
        kind: 'other',
        field: 'report_export',
        after: { report: input.report, rows: r.rows, masked: r.masked, truncated: r.truncated },
        note,
      })
    )
    return { filename: r.filename, csv: r.csv }
  },
})
