import 'server-only'
import { CLOSED, nextCircuit, type Circuit, type CircuitEvent } from '@indus/ops-ai'
import { opsDb, type $Enums } from '@indus/ops-db'
import * as Sentry from '@sentry/nextjs'
import { emitEvent } from '../../inngest/emit'
import { raiseNotification } from '../notify/raise'
import { resolveNotifications } from '../notify/resolve'
import { getSetting } from '../settings/get'

/**
 * The provider circuit breaker's store (S36-T01, board 220): one row per provider in ops.provider_circuit,
 * changed by version-checked single-row updates. Opening raises "AI service not responding" for the Owner and
 * the Helper (one notification, deduped); closing resolves it and emits ops/ai.provider.recovered so parked
 * Assistant runs carry on. Reads are cached for 15 s per process.
 */
export const AI_PROVIDER_RECOVERED = 'ops/ai.provider.recovered' as const
const NOTICE_KEY = 'ai_provider_unavailable'
const TTL_MS = 15_000

type Provider = Extract<$Enums.IntegrationProvider, 'anthropic' | 'zoho_books'>
const cache = new Map<Provider, { at: number; c: Circuit }>()

function fromRow(r: {
  state: string
  openedAt: Date | null
  lastFailureAt: Date | null
  lastFailureCode: string | null
  consecutiveFailures: number
  nextProbeAt: Date | null
  lastSuccessAt: Date | null
}): Circuit {
  return { ...r, state: r.state === 'open' || r.state === 'half_open' ? r.state : 'closed' }
}

export async function getCircuit(provider: Provider, fresh = false): Promise<Circuit> {
  const hit = cache.get(provider)
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.c
  const r = await opsDb.providerCircuit.findUnique({ where: { provider } })
  const c = r ? fromRow(r) : CLOSED
  cache.set(provider, { at: Date.now(), c })
  return c
}

/** Apply one event; returns the circuit before and after (null when another writer won the race). */
async function apply(
  provider: Provider,
  e: CircuitEvent,
  now: Date
): Promise<{ before: Circuit; after: Circuit } | null> {
  const row = await opsDb.providerCircuit.findUnique({ where: { provider } })
  if (!row) return null
  const before = fromRow(row)
  const { aiProbeMinutes } = await getSetting('system.states')
  const after = nextCircuit(before, e, now, { probeMinutes: aiProbeMinutes })
  if (after === before) return { before, after }
  const { count } = await opsDb.providerCircuit.updateMany({
    where: { provider, version: row.version },
    data: { ...after, updatedAt: now, version: { increment: 1 } },
  })
  if (!count) return null
  cache.set(provider, { at: Date.now(), c: after })
  return { before, after }
}

export async function recordProviderFailure(
  provider: Provider,
  code: string,
  now = new Date()
): Promise<void> {
  const r = await apply(provider, { kind: 'failure', code }, now)
  if (!r || r.before.state !== 'closed' || r.after.state !== 'open' || provider !== 'anthropic')
    return
  Sentry.captureMessage(`AI provider unavailable (${code}); circuit open`, 'warning')
  await raiseNotification({
    event: 'ai_provider_unavailable',
    severity: 'warning',
    title: 'Reading is delayed: the AI service is not responding.',
    body: 'Nothing is lost. Mail waits and is read when the service is back; approved sends still go.',
    dedupeKey: NOTICE_KEY,
    audience: 'all',
  })
}

export async function recordProviderSuccess(provider: Provider, now = new Date()): Promise<void> {
  const r = await apply(provider, { kind: 'success' }, now)
  if (!r || r.before.state === 'closed') return
  if (provider === 'anthropic') {
    await resolveNotifications(NOTICE_KEY, now)
    await emitEvent({ name: AI_PROVIDER_RECOVERED, data: { provider, at: now.toISOString() } })
  }
}

/** A probe is due: open → half_open (the probe job then calls the provider once). */
export async function markProbeDue(provider: Provider, now = new Date()): Promise<Circuit> {
  const r = await apply(provider, { kind: 'probe_due' }, now)
  return r ? r.after : getCircuit(provider, true)
}

/** Test seam: forget the cached readings. */
export function resetCircuitCache(): void {
  cache.clear()
}
