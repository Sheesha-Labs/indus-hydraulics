'use server'

import { z } from 'zod'
import { defineClientAction } from '../../../../../lib/define-client-action'
import { docLinkToken } from '../../../../../lib/route-params'
import {
  acceptQuotationOnline,
  createClientUpload,
} from '../../../../../server/client-portal/portal'
import { deliveryStep, poStep, youStep } from './schema'

/**
 * Board 229 · Accept this quotation. Public Server Actions (defineClientAction): the token is re-verified and the
 * link must be live on every call; uploads and submissions are rate-limited per link and per address.
 */
const PDF_OR_IMAGE = /\.(pdf|png|jpe?g)$/i

export const createPoUploadUrlAction = defineClientAction({
  name: 'createPoUploadUrl',
  schema: z.object({
    token: docLinkToken,
    filename: z.string().min(1).max(200).regex(PDF_OR_IMAGE, 'Use a PDF, PNG or JPEG file.'),
    size: z.number().int().min(1),
  }),
  prefix: '/q',
  limit: 'upload',
  handler: (i, ctx) => createClientUpload(ctx, { name: i.filename, size: i.size }),
})

export const validateAcceptStepAction = defineClientAction({
  name: 'validateAcceptStep',
  schema: z.object({
    token: docLinkToken,
    step: z.number().int().min(1).max(3),
    data: z.unknown(),
  }),
  prefix: '/q',
  limit: 'none',
  handler: async (i) => {
    const schema = i.step === 1 ? youStep : i.step === 2 ? poStep : deliveryStep
    const r = schema.safeParse(i.data)
    return r.success
      ? { ok: true as const }
      : { ok: false as const, error: r.error.issues[0]?.message ?? 'Check this step.' }
  },
})

export const acceptQuotationAction = defineClientAction({
  name: 'acceptQuotationOnline',
  schema: z
    .object({ token: docLinkToken, website: z.string().optional(), fillMs: z.number().optional() })
    .and(youStep)
    .and(poStep)
    .and(deliveryStep),
  prefix: '/q',
  limit: 'submit',
  humanCheck: true,
  handler: (i, ctx) =>
    acceptQuotationOnline(
      {
        name: i.name,
        role: i.role,
        email: i.email,
        poNumber: i.poNumber,
        poToFollow: i.poToFollow,
        po: i.po,
        deliveryAddress: i.deliveryAddress,
        notes: i.notes,
      },
      ctx
    ),
})
