'use server'

import { z } from 'zod'
import { partsCsv, PART_VIEWS, searchParts } from '../../../../data/parts'
import { defineAction } from '../../../../lib/define-action'

/** Board 162 (S29-T01): the current view as CSV (no margins; the index carries none). */
export const exportPartsAction = defineAction({
  name: 'parts.export',
  schema: z.object({
    q: z.string().trim().max(80).optional(),
    view: z.enum(PART_VIEWS).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i) => {
    const rows = []
    let cursor: string | undefined
    for (let page = 0; page < 40; page++) {
      const r = await searchParts({ ...i, ...(cursor ? { cursor } : {}) })
      rows.push(...r.rows)
      if (!r.nextCursor) break
      cursor = r.nextCursor
    }
    return { csv: partsCsv(rows), rows: rows.length }
  },
})
