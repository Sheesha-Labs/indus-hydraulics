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
  // S35-T04: "why didn't <supplier> get the RFQ for <enquiry>?" — which trade groups went to whom, and for a named
  // supplier and line, why the line did or did not go to them. Code writes every reason from the records.
  z.object({
    type: z.literal('rfq_coverage'),
    enquiryRef: z.string().trim().min(3).max(40),
    // Nullable, not optional: structured outputs allow 24 optional fields across the whole union.
    supplier: name.nullable(),
    lineNo: z.number().int().min(1).max(9999).nullable(),
  }),
  z.object({ type: z.literal('unsupported'), reason: z.string().max(200) }),
])
export type TypedQuery = z.infer<typeof typedQuerySchema>
export type TypedQueryType = TypedQuery['type']

/** The JSON wrapper the model returns (one object at the top, so the schema is an object). */
export const answerQuerySchema = z.object({ query: typedQuerySchema })
