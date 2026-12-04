import {
  approvedMakesCheckSchema,
  approvedMakesCheckUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
  type ApprovedMakesCheckOut,
} from '../../src/server/assistant/prompts/approved-makes-check.v1'
import type { ActionAi } from '../../src/server/assistant/types'

/**
 * The approved_makes_check suite (S32-T04): lines the word match cannot place, mapped by the real prompt to one of
 * the buyer's commodity names or "none". Run by hand, never in CI:
 *
 *   bun run --filter @indus/ops eval -- --suite approved-makes
 */
export { PROMPT_VERSION as APPROVED_MAKES_PROMPT }

const COMMODITIES = ['bearings', 'limit switches', 'gate valves', 'hydraulic hoses']
const CASES: Array<{ lineId: string; description: string; expect: string }> = [
  { lineId: 'l1', description: 'Taper roller brg 32222, C3 clearance', expect: 'bearings' },
  {
    lineId: 'l2',
    description: 'Pos. switch, roller lever, IP67, 1NO+1NC',
    expect: 'limit switches',
  },
  { lineId: 'l3', description: 'GV 2" class 600 RF, API 6D', expect: 'gate valves' },
  {
    lineId: 'l4',
    description: 'R13 hose assy 1-1/4" x 3 m, JIC both ends',
    expect: 'hydraulic hoses',
  },
  { lineId: 'l5', description: 'Shale shaker screen API 140', expect: 'none' },
  { lineId: 'l6', description: 'Pillow block unit UCP 210', expect: 'bearings' },
]

export async function runApprovedMakesSuite(ai: ActionAi) {
  const r = await ai.call({
    route: 'classify',
    system: SYSTEM_PARTS,
    user: approvedMakesCheckUser(
      COMMODITIES,
      CASES.map((c) => ({ lineId: c.lineId, description: c.description }))
    ),
    zod: approvedMakesCheckSchema,
    maxTokens: 1_500,
    promptVersion: PROMPT_VERSION,
  })
  if (!r.ok)
    return { cases: CASES.length, ok: 0, passes: false, failures: [{ id: 'call', what: r.reason }] }
  const got = new Map((r.value as ApprovedMakesCheckOut).lines.map((l) => [l.lineId, l]))
  const failures: Array<{ id: string; what: string }> = []
  for (const c of CASES) {
    const g = got.get(c.lineId)
    if (!g) failures.push({ id: c.lineId, what: 'missing' })
    else if (g.commodity !== c.expect && g.confidence !== 'unsure')
      failures.push({
        id: c.lineId,
        what: `${g.commodity} (${g.confidence}), expected ${c.expect}`,
      })
  }
  return {
    cases: CASES.length,
    ok: CASES.length - failures.length,
    passes: failures.length === 0,
    failures,
  }
}
