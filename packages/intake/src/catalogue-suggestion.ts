/**
 * Catalogue suggestions (S21-T05, ADR-03; used from S29): Operations proposes a product the website does not list,
 * from parts clients keep asking for. Operations never writes the website's tables: it POSTs this body, signed, to
 * the website's /api/ops/catalogue-suggestion, which creates an UNPUBLISHED draft for a person to finish.
 *
 * The type carries no supplier field of any kind (who Indus buys from never reaches the website, CLAUDE.md §14).
 * Signature: HMAC-SHA256(secret, `${ts}.${body}`), hex, with ts in Unix seconds and five minutes of skew either way.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

export const CATALOGUE_SUGGESTION_SKEW_SECONDS = 300

export const catalogueSuggestionSchema = z.strictObject({
  suggestionId: z.uuid(),
  partNo: z.string().trim().min(1).max(64),
  title: z.string().trim().min(3).max(255),
  description: z.string().trim().max(5000),
  categorySlug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/)
    .max(120)
    .optional(),
  specs: z.record(z.string().trim().min(1).max(80), z.string().trim().max(200)),
  evidence: z.strictObject({
    asks: z.number().int().min(0),
    clients: z.number().int().min(0),
    months: z.number().int().min(0),
  }),
})
export type CatalogueSuggestion = z.infer<typeof catalogueSuggestionSchema>

export function signSuggestion(body: string, ts: number, secret: string): string {
  return createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')
}

export type SuggestionVerdict =
  { ok: true } | { ok: false; reason: 'stale' | 'bad_signature' | 'malformed' }

export function verifySuggestion(
  body: string,
  ts: string | null,
  signature: string | null,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): SuggestionVerdict {
  if (!ts || !signature || !/^\d{9,11}$/.test(ts) || !/^[0-9a-f]{64}$/.test(signature))
    return { ok: false, reason: 'malformed' }
  if (Math.abs(nowSeconds - Number(ts)) > CATALOGUE_SUGGESTION_SKEW_SECONDS)
    return { ok: false, reason: 'stale' }
  const expected = Buffer.from(signSuggestion(body, Number(ts), secret), 'hex')
  const given = Buffer.from(signature, 'hex')
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? { ok: true }
    : { ok: false, reason: 'bad_signature' }
}
