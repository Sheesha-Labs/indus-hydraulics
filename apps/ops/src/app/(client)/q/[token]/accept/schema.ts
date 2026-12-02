import { z } from 'zod'

/**
 * The accept flow's fields (S18-T03, board 229), shared by the browser's step checks and the server's. The server
 * re-validates every step and the whole acceptance; nothing is trusted from the browser.
 */
export const youStep = z.object({
  name: z.string().trim().min(2, 'Write your name.').max(120),
  role: z.string().trim().max(120).optional(),
  email: z.string().trim().email('Write an email address we can reply to.').max(200),
})

export const poStep = z
  .object({
    poNumber: z.string().trim().max(80).optional(),
    poToFollow: z.boolean(),
    po: z.object({ key: z.string().max(300), filename: z.string().min(1).max(200) }).optional(),
  })
  .refine((v) => v.poToFollow || !!v.poNumber || !!v.po, {
    message: 'Add your PO number or file, or tick “PO to follow”.',
    path: ['poNumber'],
  })

export const deliveryStep = z.object({
  deliveryAddress: z.string().trim().max(600).optional(),
  notes: z.string().trim().max(1_000).optional(),
})

export const STEPS = ['You', 'Purchase order', 'Delivery', 'Confirm'] as const
