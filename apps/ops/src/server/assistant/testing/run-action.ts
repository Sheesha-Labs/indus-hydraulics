import type { ActionRequest, Json } from '../types'

/**
 * DB tests: one Assistant action down the runner's own path (resolve, gather, propose, verify, decide, then effect
 * or on-proposed), in process, as ops.assistant.run would take it. A model answer, when the action calls one, is
 * given here instead of the API (no network, no cost).
 */
export async function runActionForTest(
  request: ActionRequest,
  answer: unknown = null
): Promise<{ actionId: string; ref: string; state: string; blocked?: string }> {
  await import('../actions')
  const { actionRequestEvent } = await import('../request')
  const r = await import('../runner')
  const data = actionRequestEvent(request).data
  const resolved = await r.resolveRun(data)
  if (resolved.blocked)
    return { actionId: '', ref: '', state: 'blocked', blocked: resolved.blocked }
  const gathered = await r.gatherRun(data)
  const proposed = await r.proposeRun(data, gathered.input as Json, {
    call: async () =>
      ({
        ok: true,
        value: answer,
        costUsd: '0.000000',
        model: 'fixture',
        callIds: [],
        usage: null,
      }) as never,
  })
  if (!proposed.ok) throw new Error(`propose: ${proposed.reason} ${proposed.detail}`)
  const verified = await r.verifyRun(data, proposed.out as Json, gathered.input as Json)
  const decided = await r.decideRun({
    data,
    resolved,
    basisHash: gathered.basisHash,
    input: gathered.input as Json,
    proposal: {
      ok: true,
      verified: verified as never,
      costUsd: proposed.costUsd,
      model: proposed.model,
      promptVersion: proposed.promptVersion,
      callIds: proposed.callIds,
    },
  })
  if (decided.created && decided.state === 'running') await r.effectRun(decided.actionId)
  if (decided.created && decided.state === 'proposed') await r.proposedRun(decided.actionId)
  return { actionId: decided.actionId, ref: decided.ref, state: decided.state }
}
