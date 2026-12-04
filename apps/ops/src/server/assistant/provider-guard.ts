import 'server-only'
import { ProviderUnavailableError, retryDelayFor } from '@indus/ops-ai'
import { RetryAfterError } from 'inngest'
import {
  getCircuit,
  recordProviderFailure,
  recordProviderSuccess,
} from '../integrations/provider-circuit'
import { getSetting } from '../settings/get'

/**
 * The Assistant run's side of the AI circuit breaker (S36-T01). A provider failure in the model step records
 * the failure (the first one opens the circuit) and asks Inngest to retry the step after 2, 4 and 8 minutes;
 * after the last retry the run parks until ops/ai.provider.recovered. A success while the circuit is not closed
 * closes it. Budget and model refusals are returned outcomes, not thrown, so they never reach here.
 */
export const PROVIDER_DOWN = 'AI provider unavailable'

export async function aiCircuitOpen(): Promise<boolean> {
  return (await getCircuit('anthropic')).state !== 'closed'
}

export async function guardModelStep<T>(attempt: number, run: () => Promise<T>): Promise<T> {
  try {
    const out = await run()
    if (await aiCircuitOpen()) await recordProviderSuccess('anthropic')
    return out
  } catch (e) {
    if (!(e instanceof ProviderUnavailableError)) throw e
    await recordProviderFailure('anthropic', e.status === null ? 'network' : String(e.status))
    const { aiRetryMinutes } = await getSetting('system.states')
    throw new RetryAfterError(
      `${PROVIDER_DOWN} (${e.status ?? 'network'})`,
      `${retryDelayFor(attempt, aiRetryMinutes)}m`,
      {
        cause: e,
      }
    )
  }
}

/** The step's error after its retries: was it the provider? */
export function isProviderDown(e: unknown): boolean {
  return e instanceof Error && e.message.startsWith(PROVIDER_DOWN)
}
