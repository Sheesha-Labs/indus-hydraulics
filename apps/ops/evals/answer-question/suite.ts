import { answerQuerySchema, localDateKey, type TypedQuery } from '@indus/ops-core'
import {
  answerQuestionUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
} from '../../src/server/assistant/prompts/answer-question.v1'
import type { ActionAi } from '../../src/server/assistant/types'
import { ANSWER_CASES } from './cases'
import { scoreAnswers } from './scorer'

/**
 * The command-bar question suite (S31-T02, answer_question@1): each synthetic question through the real prompt,
 * the parsed typed query compared with the expected fields. Run by hand, never in CI:
 *
 *   bun run --filter @indus/ops eval -- --suite answer-question
 */
export { PROMPT_VERSION as ANSWER_PROMPT }

export async function runAnswerSuite(ai: ActionAi) {
  const results: Array<{ c: (typeof ANSWER_CASES)[number]; got: TypedQuery | null }> = []
  for (const c of ANSWER_CASES) {
    const r = await ai.call({
      system: SYSTEM_PARTS,
      user: answerQuestionUser(c.question, localDateKey(new Date(), 'Asia/Dubai')),
      zod: answerQuerySchema,
      maxTokens: 600,
      promptVersion: PROMPT_VERSION,
      route: 'answer',
    } as never)
    results.push({ c, got: r.ok ? (r.value as { query: TypedQuery }).query : null })
  }
  return scoreAnswers(results)
}
