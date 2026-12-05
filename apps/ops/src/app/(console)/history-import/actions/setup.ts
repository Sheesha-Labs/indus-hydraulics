'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { IMPORT_SOURCES, senderRuleSchema } from '@indus/ops-core'
import { defineAction } from '../../../../lib/define-action'
import { SafeError } from '../../../../lib/safe-message'
import { estimateImportScope } from '../../../../server/import/estimate'
import {
  confirmImportWindow,
  createImportJob,
  startImportJob,
  updateImportDraft,
  updateImportExclusions,
} from '../../../../server/import/service'
import { confirmImportUpload, createImportUploadSlot } from '../../../../server/import/uploads'

/**
 * Board 116 (and board 81's choice): the draft import, its exclusions, dropped folders, the estimate and Start.
 * Owner or Helper may set up and start; only the Owner sees or edits the never-import addresses. Nothing here can
 * send mail: the import only reads and proposes.
 */
const sources = z.array(z.enum(IMPORT_SOURCES)).min(1, 'Choose at least one source.').max(5)
const months = z.union([z.literal(3), z.literal(12), z.literal(24)])

export const saveImportDraftAction = defineAction({
  name: 'import.save_draft',
  schema: z.object({ jobId: z.uuid().nullable(), sources, monthsBack: months }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    if (!i.jobId)
      return createImportJob({ sources: i.sources, monthsBack: i.monthsBack, userId: ctx.user.id })
    await updateImportDraft(i.jobId, { sources: i.sources, monthsBack: i.monthsBack })
    return { id: i.jobId }
  },
})

export const estimateImportScopeAction = defineAction({
  name: 'import.estimate',
  schema: z.object({ sources, monthsBack: months }),
  roles: ['owner', 'helper'],
  readOnlySafe: true,
  handler: async (i) => estimateImportScope(i),
})

export const updateImportExclusionsAction = defineAction({
  name: 'import.exclusions',
  schema: z.object({
    jobId: z.uuid(),
    senderRules: z.array(senderRuleSchema).max(500),
    neverImport: z.array(z.email()).max(500).optional(),
    neverImportDomains: z.array(z.string()).max(200).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) =>
    updateImportExclusions(i.jobId, {
      senderRules: i.senderRules,
      ...(i.neverImport ? { neverImport: i.neverImport } : {}),
      ...(i.neverImportDomains ? { neverImportDomains: i.neverImportDomains } : {}),
      isOwner: ctx.user.role === 'owner',
    }),
})

export const createImportUploadAction = defineAction({
  name: 'import.upload_slot',
  schema: z.object({
    jobId: z.uuid(),
    name: z.string().min(1).max(200),
    size: z.number().int().positive(),
    folder: z.string().max(120).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i) =>
    createImportUploadSlot(i.jobId, { name: i.name, size: i.size, folder: i.folder }),
})

export const confirmImportUploadAction = defineAction({
  name: 'import.upload_confirm',
  schema: z.object({
    jobId: z.uuid(),
    key: z.string().min(10).max(300),
    filename: z.string().min(1).max(200),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => confirmImportUpload({ ...i, userId: ctx.user.id }),
})

export const startImportAction = defineAction({
  name: 'import.start',
  schema: z.object({
    jobId: z.uuid(),
    noDeployInLastHour: z.literal(true, { message: 'Tick the box first.' }),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await confirmImportWindow(i.jobId)
    const r = await startImportJob(i.jobId, ctx.user.id)
    if (!r.id) throw new SafeError('The import could not start.')
    redirect(`/history-import/${r.id}`)
  },
})
