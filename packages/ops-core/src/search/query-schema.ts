import { z } from 'zod'

/**
 * The questions the command bar can answer (S31-T02, board 208): a closed whitelist of typed queries. The model
 * only ever fills one of these objects; code runs it (Prisma, limits, masking) and writes the answer. Never SQL,
 * never a number the model made up.
 */
const limit = z.number().int().min(1).max(20)
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const name = z.string().trim().min(1).max(120)

export const QUOTATION_STATUS_WORDS = ['draft', 'sent', 'won', 'lost', 'expired'] as const
export const ENQUIRY_STAGE_GROUPS = ['new', 'sourcing', 'quoted', 'won', 'lost', 'closed'] as const
export const ORDER_STAGE_WORDS = [
  'open',
  'in_production',
  'shipping',
  'delivered',
  'invoiced',
  'paid',
] as const

export const typedQuerySchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('supplier_quotes_for_part'),
    part: name,
    includeEquivalents: z.boolean(),
    supplier: name.optional(),
    sort: z.enum(['newest', 'cheapest']),
    limit,
  }),
  z.object({
    type: z.literal('quotations'),
    client: name.optional(),
    status: z.array(z.enum(QUOTATION_STATUS_WORDS)).max(5).optional(),
    minValue: z
      .object({ amount: z.number().nonnegative(), currency: z.string().regex(/^[A-Z]{3}$/) })
      .optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
    limit,
  }),
  z.object({
    type: z.literal('enquiries'),
    client: name.optional(),
    stage: z.array(z.enum(ENQUIRY_STAGE_GROUPS)).max(6).optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
    trade: name.optional(),
    limit,
  }),
  z.object({
    type: z.literal('orders'),
    client: name.optional(),
    stage: z.array(z.enum(ORDER_STAGE_WORDS)).max(6).optional(),
    late: z.boolean().optional(),
    limit,
  }),
  z.object({
    type: z.literal('supplier_rfqs'),
    supplier: name.optional(),
    awaitingReplyDays: z.number().int().min(0).max(365).optional(),
    trade: name.optional(),
    limit,
  }),
  z.object({
    type: z.literal('invoices'),
    client: name.optional(),
    overdue: z.boolean().optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
    limit,
  }),
  z.object({
    type: z.literal('suppliers_for'),
    trade: name.optional(),
    part: name.optional(),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    limit,
  }),
  z.object({
    type: z.literal('price_history'),
    part: name,
    includeEquivalents: z.boolean(),
    limit,
  }),
  z.object({ type: z.literal('unsupported'), reason: z.string().max(200) }),
])
export type TypedQuery = z.infer<typeof typedQuerySchema>
export type TypedQueryType = TypedQuery['type']

/** The JSON wrapper the model returns (one object at the top, so the schema is an object). */
export const answerQuerySchema = z.object({ query: typedQuerySchema })
