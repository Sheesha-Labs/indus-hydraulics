import type { ActionAi } from '../../src/server/assistant/types'
import { buildRecommendCases } from './cases'
import { scoreRecommend } from './scorer'

/**
 * The #18 suite (S16-T04): six synthetic matrices through the action's own propose (ranking, the prompt, the checks
 * and the fallback). `--dry-run` answers with the code's own picks (no model, no cost) to prove the harness; a live
 * run needs OPS_ANTHROPIC_API_KEY and is run by hand, never in CI.
 *
 *   bun run --filter @indus/ops eval -- --suite recommend --dry-run
 *   bun run --filter @indus/ops eval -- --suite recommend
 */
export async function runRecommendSuite(ai: ActionAi | null) {
  const def = (await import('../../src/server/assistant/actions/recommend-sources')).default
  const cases = buildRecommendCases()
  const results = []
  for (const c of cases) {
    const use: ActionAi =
      ai ??
      ({
        call: async () => ({
          ok: true,
          value: {
            lines: c.input.lines.map((l) => ({
              lineNo: l.no,
              pick: l.deterministic.pick,
              reason: l.deterministic.reason,
              flags: l.deterministic.flags,
            })),
            summary: 'picked a source per line',
          },
          usage: {},
          costUsd: '0.000000',
          stopReason: 'end_turn',
          model: 'dry-run',
          attempts: 1,
          callIds: [],
        }),
      } as unknown as ActionAi)
    const r = await def.propose(c.input, use)
    if (!r.ok) throw new Error(`${c.id}: ${r.reason}`)
    results.push({ c, out: r.out })
  }
  return scoreRecommend(results)
}
