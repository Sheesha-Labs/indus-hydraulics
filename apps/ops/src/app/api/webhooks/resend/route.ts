import { env } from '../../../../lib/env'
import { emitEvent } from '../../../../inngest/emit'
import { parseResendEvent, verifySvix } from './svix'

/**
 * Resend → here (S19-T05, C26, ADR-04 §2.2 path 6): the delivery log of system mail (visitor emails). Verifies the
 * Svix signature with RESEND_OPS_WEBHOOK_SECRET and only hands `{ type, emailId }` to Inngest as
 * `ops/resend.event`, the svix-id as the event id (a redelivery deduplicates). NO DATABASE: nothing this route
 * imports touches @indus/ops-db (resend.graph.test.ts); ops.resend.event writes the status.
 *
 * 401 on a bad signature or a stale timestamp; 204 on an event Ops does not read (acknowledged, so Resend stops);
 * 503 without the secret or when Inngest is unreachable (Resend retries).
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const RESEND_EVENT = 'ops/resend.event' as const

export async function POST(request: Request): Promise<Response> {
  const secret = env().RESEND_OPS_WEBHOOK_SECRET
  if (!secret) return new Response(null, { status: 503 })
  const body = await request.text()
  const id = request.headers.get('svix-id')
  const check = verifySvix(
    secret,
    {
      id,
      timestamp: request.headers.get('svix-timestamp'),
      signature: request.headers.get('svix-signature'),
    },
    body
  )
  if (!check.ok) return new Response(null, { status: 401 })
  const event = parseResendEvent(body)
  if (!event) return new Response(null, { status: 204 })
  const sent = await emitEvent({ name: RESEND_EVENT, id: `resend:${id}`, data: event })
  return new Response(null, { status: sent ? 204 : 503 })
}
