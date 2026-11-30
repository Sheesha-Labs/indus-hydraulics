'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEvent } from '../../../../../../../inngest/emit'
import { RFQ_DRAFT_REQUESTED } from '../../../../../../../inngest/sourcing/rfq-draft'
import { defineAction } from '../../../../../../../lib/define-action'
import { SafeError } from '../../../../../../../lib/safe-message'
import { cleanClientDatasheet } from '../../../../../../../server/sourcing/clean-attachment'
import {
  setRecipientLanguage,
  setRfqOptions,
  updateRfqDraft,
} from '../../../../../../../server/sourcing/draft-rfq'

/**
 * Board 135 / 63 · editing an RFQ before it goes (S12-T04). Owner, and the Helper with canSendSupplierMail.
 * Every edit of a body re-runs the identifier check on the new bytes; a change of options or language redrafts the
 * RFQ (ops.rfq.draft), which re-checks every supplier's email.
 */
const roles = ['owner', 'helper'] as const
const flags = ['canSendSupplierMail'] as const
const paths = (enquiryRef: string, rfqRef: string) => {
  revalidatePath(`/enquiries/${enquiryRef}/rfqs/${rfqRef}`)
  revalidatePath(`/enquiries/${enquiryRef}/rfqs`)
  revalidatePath('/review')
}
const ids = {
  enquiryId: z.uuid(),
  enquiryRef: z.string().min(1).max(40),
  rfqId: z.uuid(),
  rfqRef: z.string().min(1).max(40),
}

async function redraft(i: { enquiryId: string; rfqId: string }, userId: string) {
  const version = `edit:${Date.now()}`
  await emitEvent({
    name: RFQ_DRAFT_REQUESTED,
    id: `rfq-draft:${i.rfqId}:${version}`,
    data: { rfqId: i.rfqId, enquiryId: i.enquiryId, userId, version },
  })
}

export const updateDraftAction = defineAction({
  name: 'rfq.draft.update',
  schema: z.object({
    ...ids,
    recipientId: z.uuid(),
    subject: z.string().trim().min(3, 'Write a subject.').max(300),
    bodyText: z.string().trim().min(10, 'Write the email.').max(20_000),
  }),
  roles,
  flags,
  handler: async (input, ctx) => {
    const out = await updateRfqDraft({ ...input, user: ctx.user })
    paths(input.enquiryRef, input.rfqRef)
    return out
  },
})

export const setOptionsAction = defineAction({
  name: 'rfq.options.set',
  schema: z.object({
    ...ids,
    options: z.strictObject({
      askValidityDays: z.number().int().min(1).max(365).optional(),
      showTargetPrice: z.boolean().optional(),
      askAlternativeMake: z.boolean().optional(),
      attachCleanedDatasheet: z.boolean().optional(),
      attachPdf: z.boolean().optional(),
    }),
  }),
  roles,
  flags,
  handler: async (input, ctx) => {
    await setRfqOptions({ rfqId: input.rfqId, options: input.options, user: ctx.user })
    await redraft(input, ctx.user.id)
    paths(input.enquiryRef, input.rfqRef)
    return { redrafting: true }
  },
})

export const setLanguageAction = defineAction({
  name: 'rfq.language.set',
  schema: z.object({ ...ids, recipientId: z.uuid(), language: z.enum(['en', 'en_zh']) }),
  roles,
  flags,
  handler: async (input, ctx) => {
    await setRecipientLanguage({ ...input, user: ctx.user })
    await redraft(input, ctx.user.id)
    paths(input.enquiryRef, input.rfqRef)
    return { redrafting: true }
  },
})

export const cleanDatasheetAction = defineAction({
  name: 'rfq.datasheet.clean',
  schema: z.object({ ...ids, storedFileId: z.uuid() }),
  roles,
  flags,
  handler: async (input, ctx) => {
    const out = await cleanClientDatasheet({ ...input, user: ctx.user })
    if (out.status === 'unsure') throw new SafeError(out.reasons.join(' '))
    await redraft(input, ctx.user.id)
    paths(input.enquiryRef, input.rfqRef)
    return { filename: out.filename }
  },
})

export const redraftAction = defineAction({
  name: 'rfq.redraft',
  schema: z.object(ids),
  roles,
  flags,
  handler: async (input, ctx) => {
    await redraft(input, ctx.user.id)
    paths(input.enquiryRef, input.rfqRef)
    return { redrafting: true }
  },
})
