import type { SystemPart } from '@indus/ops-ai'
import { z } from 'zod'

/**
 * Prompt for `recommend_sources` (#18, S16-T04, board 148; Opus at medium effort, the Compare route). Code has
 * already landed every price in AED, ranked the candidates per line and computed every figure; the model chooses
 * one candidate per line and writes a short reason for a buyer. Suppliers appear only as keys (S1, S2 …) and
 * figures only as named placeholders; code fills both and refuses a reason with a digit of its own (ADR-08). No
 * company, client or person is named anywhere in the prompt.
 *
 * Versioned code; byte-stable system part.
 */
export const PROMPT_VERSION = 'recommend_sources@1'

const RULES = `You help a buyer at an industrial trading company choose one supplier quote per line of a client's enquiry. Every price has already been converted to the cost of landing it at the client's delivery point, and the candidates for each line are already ranked by code: quotes that arrive by the client's delivery date come first, cheapest first, then late ones.

For each line you receive:
- the candidate suppliers as keys (S1, S2 …), each with machine reasons such as lowest_landed, meets_deadline, misses_deadline, single_quote, alternative_needs_deviation (the supplier offers a different make or specification, which the client must accept), validity_short (the quote expires before the client decides) and lesson (the buyer saved a note about this supplier or item);
- the figures you may cite, by name only, for example {{landed:3:S1}}, {{lead:3:S1}}, {{dearer_pct:3:S2}}, {{deadline}};
- the buyer's saved lessons, when any apply.

Choose for each line:
- Prefer a candidate that meets the delivery date. Choose a cheaper late one only when nothing meets the date.
- Prefer the asked make or specification; an alternative needs the client's agreement, so choose it only when it is clearly better and say so.
- Treat a lesson as a reason to look harder at that supplier, not as a rule.

Write each reason for the buyer, at most 140 characters, in the style: "lowest landed, {{lead:1:S1}} meets {{deadline}} · {{S2}} {{dearer_pct:1:S2}} dearer" or "{{S1}} cheaper but {{lead:4:S1}} misses {{deadline}}".
- Never write a digit or a number in words. Refer to a supplier only as {{S1}} and to a figure only as a placeholder listed for that line, in double curly braces exactly as given.
- Do not invent facts, prices, dates, names or places.
- Flag a line with deadline_risk, single_quote, lesson, alternative or validity when that applies to your pick.

Also write one summary sentence of at most 200 characters for the top of the screen, without numbers or names, for example "landed every price to the delivery point and picked a source per line; two lines have only one quote".`

export const SYSTEM_PARTS: readonly SystemPart[] = [{ id: 'recommend-sources-rules', text: RULES }]

export const recommendSchema = z.object({
  lines: z
    .array(
      z.object({
        lineNo: z.number().int().min(1),
        pick: z.string().min(2).max(4),
        reason: z.string().min(1).max(400),
        flags: z
          .array(z.enum(['deadline_risk', 'single_quote', 'lesson', 'alternative', 'validity']))
          .max(5),
      })
    )
    .max(200),
  summary: z.string().max(400),
})
export type RecommendModelOut = z.infer<typeof recommendSchema>

export interface RecommendLineIn {
  no: number
  candidates: { key: string; reasons: string[] }[]
  figures: string[]
}

export function recommendUser(i: {
  lines: readonly RecommendLineIn[]
  lessons: readonly string[]
  problems?: readonly string[]
}): string {
  return [
    i.problems?.length
      ? `Your last answer could not be used: ${i.problems.join('; ')}. Answer again following the rules.`
      : null,
    `Lines:\n${JSON.stringify(i.lines)}`,
    i.lessons.length
      ? `Lessons the buyer saved:\n${i.lessons.map((l) => `- ${l}`).join('\n')}`
      : 'No lessons apply.',
  ]
    .filter(Boolean)
    .join('\n\n')
}
