import 'server-only'
import { anthropicClient } from '@indus/ops-ai'
import { opsDb } from '@indus/ops-db'
import { emitEvent } from '../../inngest/emit'
import { env } from '../../lib/env'

/**
 * Board 218 checks (S34-T05). Fetch now asks the FX job to run (one request per hour). Check Anthropic lists the
 * models — no tokens are spent and the key is never shown — and records the outcome on the provider's row.
 */
export const FX_FETCH_REQUESTED = 'ops/fx.fetch.requested' as const

export async function requestFxFetch(now = new Date()): Promise<boolean> {
  const hour = now.toISOString().slice(0, 13)
  return emitEvent({
    name: FX_FETCH_REQUESTED,
    id: `fx-fetch:${hour}`,
    data: { requestedAt: now.toISOString() },
  })
}

type ModelsLister = () => Promise<unknown>

export async function checkAnthropic(
  deps: { list?: ModelsLister } = {}
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const key = env().OPS_ANTHROPIC_API_KEY
  const list: ModelsLister | null =
    deps.list ?? (key ? () => anthropicClient(key).models.list({ limit: 1 }) : null)
  const started = Date.now()
  let ok = false
  let message = 'No API key is configured for the Assistant.'
  if (list) {
    try {
      await list()
      ok = true
      message = 'Reached the API'
    } catch (e) {
      message =
        e instanceof Error && 'status' in e
          ? `The API answered ${(e as { status: number }).status}`
          : 'The API could not be reached'
    }
  }
  const latencyMs = Date.now() - started
  await opsDb.integrationConnection.upsert({
    where: { provider: 'anthropic' },
    create: {
      provider: 'anthropic',
      status: ok ? 'connected' : 'error',
      lastSyncAt: new Date(),
      lastError: ok ? null : message,
      errorCount: ok ? 0 : 1,
    },
    update: ok
      ? { status: 'connected', lastSyncAt: new Date(), lastError: null, errorCount: 0 }
      : { status: 'error', lastError: message, errorCount: { increment: 1 } },
  })
  return { ok, latencyMs, message }
}
