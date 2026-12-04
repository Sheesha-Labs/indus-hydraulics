import 'server-only'
import { answerQuerySchema, describeQuery, localDateKey, type TypedQuery } from '@indus/ops-core'
import { structuredCall, type StructuredCallInput, type StructuredResult } from '@indus/ops-ai'
import { z } from 'zod'
import type { OpsUser } from '../../lib/access-core'
import { aiLedger } from '../assistant/ai-ledger'
import { assistantTransport, isAssistantConfigured } from '../assistant/model'
import {
  answerQuestionUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
} from '../assistant/prompts/answer-question.v2'
import { isAssistantPaused } from '../assistant/state'
import { answerFor, runTypedQuery } from './typed-queries'

/**
 * A question in the command bar (S31-T02, board 208): the model turns it into ONE typed query (the whitelist in
 * ops-core `typedQuerySchema`); code runs it, masks it for the person and writes the sentence. The answer always
 * shows the query it ran. Paused, out of budget or not understood: the person gets search results instead, with
 * the reason. Not streamed; budget reserved before the call (structuredCall's ledger).
 */
export type Answer =
  | {
      kind: 'answer'
      answer: string
      queryText: string
      sources: Array<{ ref: string; href: string }>
      masked: boolean
    }
  | { kind: 'fallback'; note: string }

type Out = z.infer<typeof answerQuerySchema>
export type AnswerModelCall = (
  args: Omit<StructuredCallInput<Out>, 'ledger' | 'transport'>
) => Promise<StructuredResult<Out>>

const defaultCall: AnswerModelCall = (args) =>
  structuredCall({ ...args, ledger: aiLedger, transport: assistantTransport() })

export async function answerQuestion(
  question: string,
  user: OpsUser,
  deps: { call?: AnswerModelCall; paused?: () => Promise<boolean>; now?: Date } = {}
): Promise<Answer> {
  if (await (deps.paused ?? isAssistantPaused)())
    return { kind: 'fallback', note: 'The Assistant is paused; showing search results.' }
  if (!deps.call && !isAssistantConfigured())
    return { kind: 'fallback', note: 'The Assistant is not connected; showing search results.' }
  const r = await (deps.call ?? defaultCall)({
    route: 'answer',
    system: SYSTEM_PARTS,
    user: answerQuestionUser(question, localDateKey(deps.now ?? new Date(), 'Asia/Dubai')),
    zod: answerQuerySchema,
    maxTokens: 600,
    promptVersion: PROMPT_VERSION,
  })
  if (!r.ok)
    return {
      kind: 'fallback',
      note:
        r.reason === 'budget'
          ? 'AI budget reached; showing search results.'
          : "I couldn't turn that into a query; showing search results.",
    }
  const query: TypedQuery = r.value.query
  if (query.type === 'unsupported')
    return { kind: 'fallback', note: `I can't answer that from the records: ${query.reason}` }
  const result = await runTypedQuery(query, user)
  return {
    kind: 'answer',
    answer: answerFor(query, result),
    queryText: describeQuery(query, result.resolved),
    sources: result.sources.slice(0, 6),
    masked: result.masked === true,
  }
}
