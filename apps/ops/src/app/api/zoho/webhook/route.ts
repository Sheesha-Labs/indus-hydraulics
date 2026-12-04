import { timingSafeEqual } from 'node:crypto'
import { env } from '../../../../lib/env'
import { emitEvent } from '../../../../inngest/emit'

/**
 * Zoho Books workflow webhooks → here (S27-T01, ADR-17; ADR-04 §2.2 path 6): an accelerator only. Polling stays the
 * truth; this hands `{ module, id }` to Inngest as `ops/zoho.object.changed` and ops.zoho.object.changed re-reads the
 * object from Zoho. NO DATABASE: nothing this route imports touches @indus/ops-db (webhook.graph.test.ts).
 *
 * The secret is the query parameter `k` or the header X-Indus-Zoho-Key, compared in constant time with
 * ZOHO_WEBHOOK_SECRET. 401 on a wrong key; 204 on a body Ops does not read; 503 without the secret or when Inngest
 * is unreachable (Zoho retries).
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const ZOHO_OBJECT_CHANGED = 'ops/zoho.object.changed' as const
const MODULES = new Set([
  'invoices',
  'creditnotes',
  'estimates',
  'customerpayments',
  'contacts',
  'bills',
  'vendorpayments',
])

function same(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export async function POST(request: Request): Promise<Response> {
  const secret = env().ZOHO_WEBHOOK_SECRET
  if (!secret) return new Response(null, { status: 503 })
  const key =
    new URL(request.url).searchParams.get('k') ?? request.headers.get('x-indus-zoho-key') ?? ''
  if (!same(key, secret)) return new Response(null, { status: 401 })
  let body: Record<string, unknown> = {}
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return new Response(null, { status: 204 })
  }
  const zohoModule = typeof body.module === 'string' ? body.module.toLowerCase() : null
  const rawId = body.id ?? body.entity_id
  const id = typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId) : null
  if (!zohoModule || !MODULES.has(zohoModule) || !id || !/^[0-9A-Za-z_-]{1,40}$/.test(id))
    return new Response(null, { status: 204 })
  const modified =
    typeof body.last_modified_time === 'string' ? body.last_modified_time : String(Date.now())
  const sent = await emitEvent({
    name: ZOHO_OBJECT_CHANGED,
    id: `zoho-changed:${zohoModule}:${id}:${modified}`.slice(0, 200),
    data: { module: zohoModule, id },
  })
  return new Response(null, { status: sent ? 204 : 503 })
}
