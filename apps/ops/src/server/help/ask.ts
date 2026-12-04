import 'server-only'
import type { OpsUser } from '../../lib/access-core'
import { isAssistantConfigured } from '../assistant/model'
import { isAssistantPaused } from '../assistant/state'
import { answerQuestion, type AnswerModelCall } from '../search/answer-question'
import { searchHelp } from './search'

/**
 * Ask the Assistant, in Help (S35-T04, board 227). Read-only by construction: this module imports search and
 * the S31 typed-query layer only, never a write service (help-read-only.test.ts checks the import graph).
 *
 *   A how-to ("how do I…", "where…", "can I…", "what does…") or a question a help article answers well: the
 *   article's first paragraph, cited, with no model call.
 *   Anything else: the S31 path — the model picks one typed query, code runs it (masked for the person) and
 *   writes the sentence; the panel prints the query in plain words and the records as chips.
 */
export const READ_ONLY_FOOTER = 'It cannot change anything from here.'

/** A help article this good (ts_rank) answers the question without asking the model. */
export const ARTICLE_RANK = 0.3

const HOW_TO = /^\s*(how\b|where\b|can i\b|what does\b|what is\b|what's\b)/i

export type HelpAnswer =
  | { kind: 'article'; slug: string; title: string; answer: string }
  | {
      kind: 'data'
      answer: string
      queryText: string
      sources: Array<{ ref: string; href: string }>
      masked: boolean
    }
  | { kind: 'none'; note: string }

export function firstParagraph(body: string): string {
  return body.split(/\n\s*\n/)[0]!.trim()
}

export async function askAvailability(): Promise<{ ok: boolean; reason: string | null }> {
  if (await isAssistantPaused())
    return { ok: false, reason: 'The Assistant is paused. How-to answers still work.' }
  if (!isAssistantConfigured())
    return { ok: false, reason: 'The Assistant is not connected. How-to answers still work.' }
  return { ok: true, reason: null }
}

export async function askHelp(
  question: string,
  user: OpsUser,
  deps: { call?: AnswerModelCall; paused?: () => Promise<boolean>; search?: typeof searchHelp } = {}
): Promise<HelpAnswer> {
  const hits = await (deps.search ?? searchHelp)(question, 3)
  const top = hits[0]
  if (top && (HOW_TO.test(question) || top.rank >= ARTICLE_RANK))
    return { kind: 'article', slug: top.slug, title: top.title, answer: firstParagraph(top.body) }
  if (HOW_TO.test(question))
    return {
      kind: 'none',
      note: 'No help article answers that yet. Try other words, or message for help below.',
    }
  const a = await answerQuestion(question, user, {
    ...(deps.call ? { call: deps.call } : {}),
    ...(deps.paused ? { paused: deps.paused } : {}),
  })
  if (a.kind === 'fallback')
    return { kind: 'none', note: a.note.replace(/; showing search results\.?$/, '.') }
  return {
    kind: 'data',
    answer: a.answer,
    queryText: a.queryText,
    sources: a.sources,
    masked: a.masked,
  }
}
