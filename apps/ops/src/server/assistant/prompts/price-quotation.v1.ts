import type { SystemPart } from '@indus/ops-ai'
import { z } from 'zod'

/**
 * Prompt for `price_quotation` (#19, S17-T02, board 154; Sonnet at low effort, purpose price). Code has already
 * priced every line: landed cost, margin, sell price and rounding are computed, and the margin was suggested from
 * the buyer's own history. The model only explains, for a buyer: one paragraph for the quotation and one short
 * reason per line, citing figures through named placeholders that code fills (ADR-08). A digit of its own is
 * refused. No company, client or person is named anywhere in the prompt.
 *
 * Versioned code; byte-stable system part.
 */
export const PROMPT_VERSION = 'price_quotation@1'

const RULES = `You explain the prices on a draft quotation to the buyer who will approve it. The prices are already set by code: each line's landed cost to the client's delivery point, a margin on the sell price, and the sell price rounded by the buyer's rule. The margin for each line was suggested from the buyer's own earlier quotations: quotations for the same client and category in the same value band when there are enough, otherwise the same category for any client, otherwise a default.

For each line you receive the basis of its margin (client_category_band, category_band, category_default, global_default, person, slider), flags (below_floor: under the buyer's margin floor; clamped_to_hard_min: the history was even lower and the margin was raised to the minimum; last_price_lower: the last price to this client was below today's price) and the names of the figures you may cite, for example {{margin:4}}, {{avg:4}}, {{quotes:4}}, {{won:4}}, {{last:4}}, {{floor}}.

Write:
- one reason per line, at most 120 characters, for example "{{avg:3}} average over {{quotes:3}} quotes for this client, won {{won:3}}; same band" or "below the {{floor}} floor: needs your decision";
- one paragraph of at most 300 characters for the whole quotation, for example "priced every line from your history; {{below}} lines sit under the floor and need your decision; margin on sell {{qmargin}}".

Rules:
- Never write a digit or a number in words. Refer to a figure only as a placeholder listed for that line or for the quotation, in double curly braces exactly as given.
- Do not invent facts, prices, names, dates or places. Do not recommend a different price; the buyer decides.
- Plain words a buyer uses; no jargon about models or code.`

export const SYSTEM_PARTS: readonly SystemPart[] = [{ id: 'price-quotation-rules', text: RULES }]

export const priceRationaleSchema = z.object({
  paragraph: z.string().max(600),
  lines: z
    .array(z.object({ lineNo: z.number().int().min(1), reason: z.string().min(1).max(400) }))
    .max(300),
})
export type PriceRationaleOut = z.infer<typeof priceRationaleSchema>

export interface RationaleLineIn {
  no: number
  basis: string
  flags: string[]
  figures: string[]
}

export function priceRationaleUser(i: {
  lines: readonly RationaleLineIn[]
  quotationFigures: readonly string[]
  problems?: readonly string[]
}): string {
  return [
    i.problems?.length
      ? `Your last answer could not be used: ${i.problems.join('; ')}. Answer again following the rules.`
      : null,
    `Quotation figures: ${i.quotationFigures.map((f) => `{{${f}}}`).join(', ')}`,
    `Lines:\n${JSON.stringify(i.lines)}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}
