'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { defineAction } from '../../../../lib/define-action'
import { SafeError } from '../../../../lib/safe-message'
import {
  markSummaryOpened,
  requestUndoImport,
  rerunImportJob,
  startLegacyDeltaImport,
} from '../../../../server/import/service'

/**
 * Board 121 (S20-T06): Run again (a new incremental job; earlier decisions kept) and Undo import (Owner only,
 * typed "UNDO"; untouched records removed by ops.import.undo, Gmail and Zoho untouched). Opening the summary the
 * first time finishes the job, and Today shows its first-morning card.
 */
const job = z.object({ jobId: z.uuid() })

export const rerunImportAction = defineAction({
  name: 'import.rerun',
  schema: job,
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await rerunImportJob(i.jobId, ctx.user.id)
    redirect('/history-import')
  },
})

/** S21-T02: the final read of the old admin before its allocators are frozen (checklist step 3). */
export const startLegacyDeltaAction = defineAction({
  name: 'import.legacy_delta',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async (_i, ctx) => {
    await startLegacyDeltaImport(ctx.user.id)
    redirect('/history-import')
  },
})

export const undoImportAction = defineAction({
  name: 'import.undo',
  schema: z.object({ jobId: z.uuid(), confirm: z.string() }),
  roles: ['owner'],
  handler: async (i) => {
    if (i.confirm.trim() !== 'UNDO') throw new SafeError('Type UNDO to confirm.')
    await requestUndoImport(i.jobId)
    return { requested: true }
  },
})

export const summaryOpenedAction = defineAction({
  name: 'import.summary_opened',
  schema: job,
  roles: ['owner', 'helper'],
  handler: async (i) => {
    await markSummaryOpened(i.jobId)
    return { ok: true }
  },
})
