'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../lib/define-action'
import {
  pauseImportJob,
  resumeImportJob,
  retryImportStage,
} from '../../../../server/import/service'

/**
 * Board 117 (S20-T04): Pause stops after the current page (the cursor is written inside each page's step, so nothing
 * is read twice on Resume); Retry stage re-runs a failed or paused stage. Owner or Helper.
 */
const job = z.object({ jobId: z.uuid() })

export const pauseImportAction = defineAction({
  name: 'import.pause',
  schema: job,
  roles: ['owner', 'helper'],
  handler: async (i) => {
    await pauseImportJob(i.jobId)
    revalidatePath(`/history-import/${i.jobId}`)
    return { paused: true }
  },
})

export const resumeImportAction = defineAction({
  name: 'import.resume',
  schema: job,
  roles: ['owner', 'helper'],
  handler: async (i) => {
    await resumeImportJob(i.jobId)
    revalidatePath(`/history-import/${i.jobId}`)
    return { resumed: true }
  },
})

export const retryImportStageAction = defineAction({
  name: 'import.retry_stage',
  schema: z.object({ jobId: z.uuid(), stage: z.string().min(3).max(40) }),
  roles: ['owner', 'helper'],
  handler: async (i) => {
    await retryImportStage(i.jobId, i.stage)
    revalidatePath(`/history-import/${i.jobId}`)
    return { retried: true }
  },
})
