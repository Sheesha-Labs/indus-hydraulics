'use server'

import { z } from 'zod'
import { defineClientAction } from '../../../../../lib/define-client-action'
import { docLinkToken } from '../../../../../lib/route-params'
import { createClientUpload, submitChangeRequest } from '../../../../../server/client-portal/portal'

/** Board 229 · Ask for changes. Public Server Actions; the token is re-verified on every call. */
const PDF_OR_IMAGE = /\.(pdf|png|jpe?g)$/i

export const createChangeUploadUrlAction = defineClientAction({
  name: 'createChangeUploadUrl',
  schema: z.object({
    token: docLinkToken,
    filename: z.string().min(1).max(200).regex(PDF_OR_IMAGE, 'Use a PDF, PNG or JPEG file.'),
    size: z.number().int().min(1),
  }),
  prefix: '/q',
  limit: 'upload',
  handler: (i, ctx) => createClientUpload(ctx, { name: i.filename, size: i.size }),
})

export const submitChangeRequestAction = defineClientAction({
  name: 'submitChangeRequest',
  schema: z.object({
    token: docLinkToken,
    lines: z.array(z.number().int().min(1).max(10_000)).max(500),
    message: z.string().trim().min(1, 'Write what you would like changed.').max(4_000),
    files: z
      .array(z.object({ key: z.string().max(300), filename: z.string().min(1).max(200) }))
      .max(6),
    website: z.string().optional(),
    fillMs: z.number().optional(),
  }),
  prefix: '/q',
  limit: 'submit',
  humanCheck: true,
  handler: (i, ctx) =>
    submitChangeRequest({ lines: i.lines, message: i.message, files: i.files }, ctx),
})
