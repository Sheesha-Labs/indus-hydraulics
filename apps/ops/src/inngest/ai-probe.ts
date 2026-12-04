import { probeDue, structuredCall } from '@indus/ops-ai'
import { z } from 'zod'
import { aiLedger } from '../server/assistant/ai-ledger'
import { PROMPT_VERSION, SYSTEM_PARTS } from '../server/assistant/prompts/health-probe.v1'
import { assistantTransport, isAssistantConfigured } from '../server/assistant/model'
import {
  getCircuit,
  markProbeDue,
  recordProviderFailure,
  recordProviderSuccess,
} from '../server/integrations/provider-circuit'
import { defineOpsFunction } from './define'

/**
 * ops.ai.probe (S36-T01, board 220): every two minutes; does nothing while the AI circuit is closed. Once the
 * probe is due it sends one tiny Haiku call (purpose health_probe, 16 tokens). A success closes the circuit and
 * emits ops/ai.provider.recovered, which resumes every parked Assistant run; a failure opens it again for the
 * next interval. Exempt from Pause (it changes nothing a person sees, and costs a fraction of a cent).
 */

export const aiProbe = defineOpsFunction(
  { id: 'ops.ai.probe', lane: 'house', retries: 0, pause: 'exempt' },
  { cron: 'TZ=Asia/Dubai */2 * * * *' },
  async ({ step }) => {
    const c = await step.run('circuit', () => getCircuit('anthropic', true))
    if (c.state === 'closed' || !isAssistantConfigured()) return { skipped: 'closed' }
    const now = new Date()
    const due = await step.run('due', async () =>
      probeDue(await markProbeDue('anthropic', now), now)
    )
    if (!due) return { skipped: 'not-due' }
    return step.run('probe', async () => {
      try {
        const r = await structuredCall({
          route: 'probe',
          system: SYSTEM_PARTS,
          user: 'ok?',
          zod: z.object({ ok: z.boolean() }),
          maxTokens: 16,
          promptVersion: PROMPT_VERSION,
          ledger: aiLedger,
          transport: assistantTransport(),
        })
        // A budget refusal is not the provider: leave the circuit as it is.
        if (!r.ok && r.reason === 'budget') return { probe: 'budget' }
        await recordProviderSuccess('anthropic')
        return { probe: 'ok' }
      } catch (e) {
        await recordProviderFailure('anthropic', e instanceof Error ? e.name : 'unknown')
        return { probe: 'failed' }
      }
    })
  }
)
