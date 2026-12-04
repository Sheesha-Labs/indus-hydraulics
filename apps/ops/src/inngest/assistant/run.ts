import { ACTION_REQUESTED, type ActionRequestedData } from '../../server/assistant/request'
import {
  decideRun,
  definitionOf,
  effectRun,
  gatherRun,
  proposedRun,
  proposeRun,
  recordRun,
  resolveRun,
  actionAi,
  preferenceBlockFor,
  verifyRun,
  type ResolveOutcome,
} from '../../server/assistant/runner'
import type { Json } from '../../server/assistant/types'
import {
  aiCircuitOpen,
  guardModelStep,
  isProviderDown,
} from '../../server/assistant/provider-guard'
import { AI_PROVIDER_RECOVERED } from '../../server/integrations/provider-circuit'
import { defineOpsFunction } from '../define'
import { emitEvent } from '../emit'

// Action modules register themselves on import.
import '../../server/assistant/actions'

/**
 * ops.assistant.run (S05-T02, ADR-09, 10-architecture §4.8): one run per `ops/action.requested`.
 *
 *   resolve   the level (interim resolver); paused → wait for ops/assistant.resumed, then resolve again;
 *             blocked by origin, off, never or budget → no row, counted as skipped
 *   gather    the input and its versions (basisHash)
 *   propose   model calls only; no DB transaction is open across them (CLAUDE.md §7.4)
 *   verify    deterministic
 *   decide    insert the immutable action (replays return the existing one)
 *   effect    for running actions: def.effect in one transaction, then done (or failed with a reason)
 *   on-proposed  for a proposal: what the record shows while it waits (e.g. a message marked Unsure)
 *   emit      the effect's events, after commit
 *   record    live counters
 *
 * (decision) The plan's concurrency [group ≤ 3, recordKey ≤ 1] does not fit the free plan's shared lanes
 * (2026-11-23): the run queues in the live lane with ONE per-key limit, one run per record at a time. The
 * idempotency key is both the event id and the function's idempotency expression, and the database's unique
 * key is the last word.
 */
export const assistantRun = defineOpsFunction(
  {
    id: 'ops.assistant.run',
    lane: 'live',
    perKey: { key: 'event.data.recordKey', limit: 1 },
    // S36-T01: 3, not 2 (architecture §4.8), so a provider outage retries the model step at +2, +4 and +8 min.
    retries: 3,
    idempotency: 'event.data.idempotencyKey',
    pause: 'wait',
  },
  { event: ACTION_REQUESTED },
  async ({ event, step, attempt }) => {
    const data = event.data as unknown as ActionRequestedData

    let resolved: ResolveOutcome = await step.run('resolve', () => resolveRun(data))
    if (resolved.blocked === 'paused') {
      await step.waitForEvent('wait-for-resume', { event: 'ops/assistant.resumed', timeout: '7d' })
      resolved = await step.run('resolve-after-resume', () => resolveRun(data))
    }
    if (resolved.blocked) {
      await step.run('record-skipped', () => recordRun({ skipped: true }))
      return { skipped: resolved.blocked }
    }

    // S36-T01: while the AI service is down, park here (nothing fails, nothing is lost) until a probe succeeds.
    if (await step.run('ai-circuit', () => aiCircuitOpen()))
      await step.waitForEvent('wait-for-ai', { event: AI_PROVIDER_RECOVERED, timeout: '1d' })

    const gathered = await step.run('gather', () => gatherRun(data))
    // S07-T05: learned preferences for drafting and classification, read before the model step (no DB inside it).
    const preferences = await step.run('preferences', () => preferenceBlockFor(data))
    const propose = () =>
      guardModelStep(attempt, () =>
        proposeRun(data, gathered.input as Json, actionAi(data, preferences))
      )
    let proposed: Awaited<ReturnType<typeof proposeRun>>
    try {
      proposed = (await step.run('propose', propose)) as Awaited<ReturnType<typeof proposeRun>>
    } catch (e) {
      // Retried at +2, +4 and +8 minutes and still down: wait for the service, then try once more.
      if (!isProviderDown(e)) throw e
      await step.waitForEvent('wait-for-ai-after-retries', {
        event: AI_PROVIDER_RECOVERED,
        timeout: '1d',
      })
      proposed = (await step.run('propose-after-recovery', propose)) as Awaited<
        ReturnType<typeof proposeRun>
      >
    }
    const verified = proposed.ok
      ? await step.run('verify', () =>
          verifyRun(data, proposed.out as Json, gathered.input as Json)
        )
      : null

    const decided = await step.run('decide', () =>
      decideRun({
        data,
        resolved,
        basisHash: gathered.basisHash,
        input: gathered.input as Json,
        proposal:
          proposed.ok && verified
            ? {
                ok: true,
                verified: verified as never,
                costUsd: proposed.costUsd,
                model: proposed.model,
                promptVersion: proposed.promptVersion,
                callIds: proposed.callIds,
              }
            : {
                ok: false,
                reason: proposed.ok ? 'invalid' : proposed.reason,
                detail: proposed.ok ? 'Verification did not run' : proposed.detail,
                costUsd: proposed.costUsd,
                callIds: proposed.callIds,
              },
      })
    )

    const effect =
      decided.created && decided.state === 'running'
        ? await step.run('effect', () => effectRun(decided.actionId))
        : { state: 'skipped' as const }

    const onProposed =
      decided.created && decided.state === 'proposed'
        ? await step.run('on-proposed', () => proposedRun(decided.actionId))
        : { emit: [] }

    // Events go out after the transactions commit, never from inside them.
    const events = [...(effect.emit ?? []), ...onProposed.emit]
    if (events.length) {
      await step.run('emit', async () => {
        for (const e of events)
          await emitEvent({ name: e.name, data: e.data, ...(e.id ? { id: e.id } : {}) })
      })
    }

    await step.run('record', () =>
      recordRun({ surface: definitionOf(data.actionKey).surface, actionKey: data.actionKey })
    )
    return {
      actionId: decided.actionId,
      ref: decided.ref,
      state: decided.state,
      effect: effect.state,
    }
  }
)
