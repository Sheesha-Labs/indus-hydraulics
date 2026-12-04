import type { SystemPart } from '@indus/ops-ai'
import { z } from 'zod'

/**
 * Prompt for the report insight notes (S33-T03/T04, boards 54 and 55; Sonnet at low effort, purpose summarise).
 * The model sees only facts computed by code, each with an id, a sentence and its figures. It writes at most three
 * short insights, each citing the fact ids it uses; code then refuses any insight with a number that is not in a
 * cited fact, a stock claim, or more than 220 characters (insight-verify.ts). Byte-stable system part.
 */
export const PROMPT_VERSION = 'report_insights@1'

const RULES = `You write short insight notes for an internal sales report of an industrial trading company. The company sources parts from suppliers for each enquiry; it holds no stock and never says it does.

You are given facts that code computed from the records. Each fact has an id, a sentence and its figures. You narrate these facts for a busy owner.

Rules:
- Write at most three insights. Each is one or two plain sentences, at most 220 characters.
- Every insight cites the ids of the facts it uses in factIds. You may combine facts.
- Never introduce a number that is not in a cited fact. Copy figures as the facts write them. Do not compute new percentages, totals or differences.
- Do not mention stock, warehouses, ex-stock or holding goods.
- No names of suppliers, clients or people. Categories may be named as the facts name them.
- Say what the facts show, not what to feel. Prefer the most decision-useful facts: why quotations are lost, where the win rate is high or low, how far the price was off.
- If the facts are thin, write one insight that says so plainly.`

export const SYSTEM_PARTS: readonly SystemPart[] = [{ id: 'report-insights-rules', text: RULES }]

export const insightsSchema = z.object({
  insights: z
    .array(
      z.object({
        text: z.string().min(1).max(400),
        factIds: z.array(z.string().min(1).max(80)).min(1).max(8),
      })
    )
    .max(3),
})
export type InsightsModelOut = z.infer<typeof insightsSchema>

export function insightsUser(i: {
  report: 'winloss' | 'pipeline'
  period: string
  facts: ReadonlyArray<{
    id: string
    text: string
    values: ReadonlyArray<{ key: string; display: string }>
  }>
}): string {
  const title = i.report === 'winloss' ? 'Win and loss' : 'Pipeline and margin'
  return [
    `Report: ${title}. Period: ${i.period}.`,
    'Facts (JSON):',
    JSON.stringify(
      i.facts.map((f) => ({ id: f.id, sentence: f.text, figures: f.values.map((v) => v.display) })),
      null,
      0
    ),
  ].join('\n')
}
