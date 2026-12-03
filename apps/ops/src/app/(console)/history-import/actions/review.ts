'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../lib/define-action'
import { SafeError } from '../../../../lib/safe-message'
import { emitEvent } from '../../../../inngest/emit'
import '../../../../server/import/materialise'
import { acceptCandidates, decideCandidate } from '../../../../server/import/candidates'
import {
  keepSeparate,
  setCandidateChoice,
  sureCompaniesWaiting,
} from '../../../../server/import/review'

/**
 * Boards 118–120 (S20-T05): accept Sure rows together (over 500 queued to ops.import.accept), decide the others one
 * by one, merge or keep companies separate, resolve "Not a company?", fix an enquiry's status, unlink, link a thread
 * or keep an orphan quotation. Owner or Helper. Companies come first: enquiries reference their clients.
 */
const id = z.uuid()
const path = (jobId: string, tab: string) => `/history-import/${jobId}/review/${tab}`

export const acceptImportCandidatesAction = defineAction({
  name: 'import.accept_sure',
  schema: z.object({
    jobId: id,
    entity: z.enum([
      'company',
      'enquiry',
      'quotation',
      'part',
      'supplier_quote_line',
      'callback',
      'order',
    ]),
    ids: z.array(id).max(500).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    if (i.entity === 'enquiry' && (await sureCompaniesWaiting(i.jobId)))
      throw new SafeError('Finish the Companies tab first: enquiries reference their clients.')
    const first = await acceptCandidates({
      jobId: i.jobId,
      entity: i.entity,
      ...(i.ids ? { ids: i.ids } : {}),
      userId: ctx.user.id,
    })
    if (first.more)
      await emitEvent({
        name: 'ops/import.accept.requested',
        data: { jobId: i.jobId, entity: i.entity, userId: ctx.user.id },
      })
    revalidatePath(`/history-import/${i.jobId}`, 'layout')
    return first
  },
})

export const decideImportCandidateAction = defineAction({
  name: 'import.decide',
  schema: z.object({
    jobId: id,
    candidateId: id,
    decision: z.enum(['accept', 'skip', 'merge']),
    mergeWith: id.optional(),
    choice: z.record(z.string(), z.union([z.string(), z.boolean(), z.number()])).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const d =
      i.decision === 'skip'
        ? ({ kind: 'skip' } as const)
        : i.decision === 'merge'
          ? ({ kind: 'merge', withCandidateId: i.mergeWith! } as const)
          : ({ kind: 'accept', ...(i.choice ? { choice: i.choice } : {}) } as const)
    const r = await decideCandidate({ id: i.candidateId, decision: d, userId: ctx.user.id })
    revalidatePath(`/history-import/${i.jobId}`, 'layout')
    return r
  },
})

export const keepCompaniesSeparateAction = defineAction({
  name: 'import.keep_separate',
  schema: z.object({ jobId: id, a: id, b: id }),
  roles: ['owner', 'helper'],
  handler: async (i) => {
    await keepSeparate(i.a, i.b)
    revalidatePath(path(i.jobId, 'companies'))
    return { kept: true }
  },
})

export const setImportedEnquiryStatusAction = defineAction({
  name: 'import.fix_status',
  schema: z.object({
    jobId: id,
    candidateId: id,
    status: z.enum(['won', 'lost', 'no_reply', 'quoted', 'open']),
  }),
  roles: ['owner', 'helper'],
  handler: async (i) => {
    await setCandidateChoice(i.candidateId, { status: i.status })
    revalidatePath(path(i.jobId, 'enquiries'))
    return { status: i.status }
  },
})

export const unlinkImportedQuotationAction = defineAction({
  name: 'import.unlink_quotation',
  schema: z.object({ jobId: id, candidateId: id }),
  roles: ['owner', 'helper'],
  handler: async (i) => {
    await setCandidateChoice(i.candidateId, { indusQ: [] })
    revalidatePath(path(i.jobId, 'enquiries'))
    return { unlinked: true }
  },
})
