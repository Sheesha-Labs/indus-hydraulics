'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { writeAudit } from '../../../../../../lib/audit'
import { defineAction, SafeError } from '../../../../../../lib/define-action'
import { opsDbReadEnquiryId } from '../../../../../../server/tenders/lookup'
import {
  attachEvidence,
  confirmTenderUpload,
  createTenderDocSlot,
  requestRequirementRead,
  setRequirementStatus,
} from '../../../../../../server/tenders/requirements'

/**
 * Board 173 actions (S32-T02): a signed upload slot and its confirmation for a tender document, an addendum,
 * evidence for one requirement or a renewal notice; a requirement's status (N/A needs a note); a company
 * document as a requirement's evidence. Each records its activity in its own transaction; the read is asked
 * after the commit.
 */
const ref = z.string().regex(/^ENQ-\d{4}-\d{3,}$/, 'An enquiry reference, like ENQ-2026-0001')
const revalidate = (r: string) => revalidatePath(`/enquiries/${r}/tender/requirements`)

export const tenderDocSlotAction = defineAction({
  name: 'tenders.doc_slot',
  schema: z.object({
    enquiryRef: ref,
    name: z.string().min(1).max(200),
    size: z.number().int().positive(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i) =>
    createTenderDocSlot(await opsDbReadEnquiryId(i.enquiryRef), { name: i.name, size: i.size }),
})

const purpose = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tender_document') }),
  z.object({ kind: z.literal('tender_addendum') }),
  z.object({ kind: z.literal('evidence'), requirementId: z.uuid() }),
  z.object({ kind: z.literal('renewal'), complianceDocumentId: z.uuid() }),
  z.object({ kind: z.literal('bid_item'), itemId: z.uuid() }),
  z.object({ kind: z.literal('receipt') }),
])

export const confirmTenderUploadAction = defineAction({
  name: 'tenders.doc_confirm',
  schema: z.object({
    enquiryRef: ref,
    key: z.string().min(10).max(300),
    filename: z.string().min(1).max(200),
    purpose,
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await opsDbReadEnquiryId(i.enquiryRef)
    const out = await confirmTenderUpload({
      enquiryId,
      key: i.key,
      filename: i.filename,
      purpose: i.purpose,
      actor: ctx.user,
    })
    await ctx.withTx((tx) => writeAudit(tx, ctx.user.id, out.audit))
    if (out.read) await requestRequirementRead(enquiryId, out.read.documentId, out.read.sha256)
    revalidate(i.enquiryRef)
    return { documentId: out.documentId, storedFileId: out.storedFileId, reading: !!out.read }
  },
})

export const setRequirementStatusAction = defineAction({
  name: 'tenders.requirement_status',
  schema: z.object({
    enquiryRef: ref,
    requirementId: z.uuid(),
    status: z.enum(['ready', 'missing', 'in_progress', 'not_applicable']),
    note: z.string().trim().max(500).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await ctx.withTx(async (tx) =>
      writeAudit(
        tx,
        ctx.user.id,
        await setRequirementStatus(
          tx,
          i.requirementId,
          { status: i.status, note: i.note },
          ctx.user
        )
      )
    )
    revalidate(i.enquiryRef)
    return { done: true }
  },
})

export const attachCompanyDocAction = defineAction({
  name: 'tenders.requirement_company_doc',
  schema: z.object({ enquiryRef: ref, requirementId: z.uuid(), complianceDocumentId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await ctx.withTx(async (tx) => {
      const t = await tx.tender.findFirst({
        where: { enquiry: { ref: i.enquiryRef } },
        select: { id: true },
      })
      if (!t) throw new SafeError('This enquiry is not a tender.')
      await writeAudit(
        tx,
        ctx.user.id,
        await attachEvidence(
          tx,
          i.requirementId,
          { complianceDocumentId: i.complianceDocumentId },
          t.id
        )
      )
    })
    revalidate(i.enquiryRef)
    return { done: true }
  },
})
