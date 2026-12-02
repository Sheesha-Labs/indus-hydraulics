import { z } from 'zod'

/**
 * The one contract between the website and Indus Operations (S19-T01, C25, ADR-23): a website submission, as the
 * storefront writes it into `public.ops_intake_event` in the same transaction as its own rows, and as Ops reads it
 * back. Version 1. Pure Zod: no database client, no React, no Node-only import, so both apps may import it.
 *
 * Unknown keys are stripped (a newer storefront may send more than this Ops reads); limits are hard, so a payload
 * that exceeds them is refused rather than truncated silently.
 */
export const INTAKE_EVENT_NAME = 'ops/intake.received' as const
export const INTAKE_SCHEMA_VERSION = 1 as const

export const INTAKE_FORMS = [
  'contact',
  'markets',
  'manufacturing',
  'quality_control',
  'industries',
  'callback',
] as const
export type IntakeForm = (typeof INTAKE_FORMS)[number]

const text = (max: number) => z.string().trim().max(max)

const contact = z.object({
  name: text(200).min(1),
  company: text(200).optional(),
  email: z.string().trim().toLowerCase().email().max(200),
  phoneE164: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$/)
    .optional(),
  phoneCountry: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  country: text(80).optional(),
})

const line = z.object({
  text: text(2_000).min(1),
  qty: z.number().positive().max(10_000_000).optional(),
  uom: text(20).optional(),
  productId: text(64).optional(),
  variantId: text(64).optional(),
  sku: text(120).optional(),
  productSlug: text(200).optional(),
})

const callback = z.object({
  category: text(120).optional(),
  description: text(2_000).optional(),
  surface: text(60),
  trigger: text(60),
  deskOpen: z.boolean(),
  requestedAt: z.iso.datetime({ offset: true }),
})

const page = z.object({
  url: text(2_000).optional(),
  title: text(300).optional(),
  referrer: text(2_000).optional(),
  market: text(80).optional(),
})

const campaign = z.object({
  source: text(200).optional(),
  medium: text(200).optional(),
  campaign: text(200).optional(),
  term: text(200).optional(),
  content: text(200).optional(),
})

const attachment = z.object({
  bucket: text(100).min(1),
  path: text(500).min(1),
  filename: text(200).min(1),
  size: z.number().int().min(0),
  mime: text(120),
})

export const WebsiteSubmissionV1 = z
  .object({
    v: z.literal(1),
    kind: z.enum(['website_rfq', 'callback']),
    form: z.enum(INTAKE_FORMS),
    contact,
    lines: z.array(line).max(200).default([]),
    message: text(8_000).optional(),
    callback: callback.optional(),
    page: page.default({}),
    campaign: campaign.default({}),
    attachments: z.array(attachment).max(6).default([]),
    legacy: z.object({
      table: z.enum(['rfqs', 'callback_leads']),
      id: text(64).min(1),
      code: text(64).optional(),
    }),
    ipHash: text(128).optional(),
    test: z.boolean().optional(),
  })
  .refine((s) => s.kind !== 'callback' || (!!s.callback && s.form === 'callback'), {
    message: 'A call-back carries its callback block and the callback form',
    path: ['callback'],
  })

export type WebsiteSubmission = z.output<typeof WebsiteSubmissionV1>
export type WebsiteSubmissionInput = z.input<typeof WebsiteSubmissionV1>

export type ParseResult =
  { success: true; data: WebsiteSubmission } | { success: false; error: string }

/** Parse an outbox payload; the error is a short summary safe to store (field paths and messages, no values). */
export function parseSubmission(raw: unknown): ParseResult {
  const r = WebsiteSubmissionV1.safeParse(raw)
  if (r.success) return { success: true, data: r.data }
  const summary = r.error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('; ')
  return { success: false, error: summary }
}

/** The outbox row the storefront inserts in its own transaction (column names as in public.ops_intake_event). */
export interface OutboxRow {
  kind: WebsiteSubmission['kind']
  schemaVersion: number
  sourceTable: 'rfqs' | 'callback_leads'
  sourceId: string
  payload: WebsiteSubmission
}

export function toOutboxRow(payload: WebsiteSubmissionInput): OutboxRow {
  const parsed = WebsiteSubmissionV1.parse(payload)
  return {
    kind: parsed.kind,
    schemaVersion: INTAKE_SCHEMA_VERSION,
    sourceTable: parsed.legacy.table,
    sourceId: parsed.legacy.id,
    payload: parsed,
  }
}
