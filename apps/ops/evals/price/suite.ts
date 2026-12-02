import type { ActionAi } from '../../src/server/assistant/types'
import { buildPriceCases } from './cases'
import { scorePrice } from './scorer'

/**
 * The #19 suite (S17-T02): six synthetic priced quotations through the action's own propose (the prompt, the
 * placeholder checks and the fallback). `--dry-run` answers nothing (the code writes every reason; no model, no cost)
 * to prove the harness; a live run needs OPS_ANTHROPIC_API_KEY and is run by hand, never in CI.
 *
 *   bun run --filter @indus/ops eval -- --suite price --dry-run
 *   bun run --filter @indus/ops eval -- --suite price
 */
export async function runPriceSuite(ai: ActionAi | null) {
  const def = (await import('../../src/server/assistant/actions/price-quotation')).default
  const results = []
  for (const c of buildPriceCases()) {
    const use: ActionAi =
      ai ??
      ({
        call: async () => ({ ok: false, costUsd: '0.000000', callIds: [], reason: 'dry-run' }),
      } as unknown as ActionAi)
    const r = await def.propose(c.input, use)
    if (!r.ok || r.out.mode !== 'price') throw new Error(`${c.id}: no price output`)
    results.push({ c, out: r.out })
  }
  return scorePrice(results)
}
