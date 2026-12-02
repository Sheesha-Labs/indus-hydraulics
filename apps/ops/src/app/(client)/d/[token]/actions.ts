'use server'

import { z } from 'zod'
import { defineClientAction } from '../../../../lib/define-client-action'
import { docLinkToken } from '../../../../lib/route-params'
import { createClientUpload, uploadPaymentAdvice } from '../../../../server/client-portal/portal'

/** Board 230 · Upload payment advice (proforma pages). Public; the token is re-verified on every call. */
const PDF_OR_IMAGE = /\.(pdf|png|jpe?g)$/i

export const createAdviceUploadUrlAction = defineClientAction({
  name: 'createAdviceUploadUrl',
  schema: z.object({
    token: docLinkToken,
    filename: z.string().min(1).max(200).regex(PDF_OR_IMAGE, 'Use a PDF, PNG or JPEG file.'),
    size: z.number().int().min(1),
  }),
  prefix: '/d',
  limit: 'upload',
  handler: (i, ctx) => createClientUpload(ctx, { name: i.filename, size: i.size }),
})

export const uploadPaymentAdviceAction = defineClientAction({
  name: 'uploadPaymentAdvice',
  schema: z.object({
    token: docLinkToken,
    file: z.object({ key: z.string().max(300), filename: z.string().min(1).max(200) }),
  }),
  prefix: '/d',
  limit: 'submit',
  handler: (i, ctx) => uploadPaymentAdvice(i.file, ctx),
})
