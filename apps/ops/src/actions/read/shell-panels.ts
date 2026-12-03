'use server'

import { err, ok, type Result } from '@indus/ops-core'
import * as Sentry from '@sentry/nextjs'
import { z } from 'zod'
import { requireOpsUser } from '../../lib/access'
import type { OpsUser } from '../../lib/access-core'
import { answerQuestion, type Answer } from '../../server/search/answer-question'
import { commandSearch, searchAttachments } from '../../server/search/command-search'
import { isExpectedRefusal, SAFE_MESSAGES, safeMessage } from '../../lib/safe-message'

/**
 * Read actions behind the shell's client panels (05 §6.3: "data via read actions"). Each checks the session
 * itself and returns `Result<T>`. S02: frames only, so every one answers with nothing; the sprint named on
 * each fills the body.
 */

async function read<T>(run: () => T | Promise<T>): Promise<Result<T>> {
  return readAs(() => run())
}

async function readAs<T>(run: (user: OpsUser) => T | Promise<T>): Promise<Result<T>> {
  try {
    const user = await requireOpsUser()
    return ok(await run(user))
  } catch (e) {
    if (!isExpectedRefusal(e)) Sentry.captureException(e)
    return err(safeMessage(e))
  }
}

// ── Command bar (S01) ─────────────────────────────────────────────────────────────────────────────────

export type CommandGroupKey = 'records' | 'emails' | 'attachments' | 'parts'

export interface CommandHit {
  id: string
  title: string
  sub?: string
  href: string
  /** Text to highlight inside `sub` (the matched reference in an email snippet). */
  mark?: string
}

export interface CommandSearch {
  /** Echoed back so the bar drops a response that arrives after a newer one. */
  seq: number
  groups: Array<{ key: CommandGroupKey; label: string; hits: CommandHit[] }>
}

const searchSchema = z.object({ q: z.string().max(200), seq: z.number().int().nonnegative() })

/**
 * Records, emails and parts for the command bar (board 208, S31-T02): exact references first, then full text and
 * trigram; emails with a highlighted snippet; parts by compact key. Attachments come in a second phase
 * (`searchCommandAttachments`). Helper masking is applied in the query.
 */
export async function searchCommand(q: string, seq: number): Promise<Result<CommandSearch>> {
  const parsed = searchSchema.safeParse({ q, seq })
  if (!parsed.success) return err(SAFE_MESSAGES.invalid)
  return readAs(async (user) => {
    const text = parsed.data.q.trim()
    if (text.length < 2) return { seq: parsed.data.seq, groups: [] }
    const g = await commandSearch(text, user)
    return {
      seq: parsed.data.seq,
      groups: [
        { key: 'records', label: 'Records', hits: g.records },
        { key: 'emails', label: 'Emails', hits: g.emails },
        { key: 'parts', label: 'Parts', hits: g.parts },
      ],
    }
  })
}

/** The second phase: text read inside attachments and documents (slower; records and emails show first). */
export async function searchCommandAttachments(
  q: string,
  seq: number
): Promise<Result<CommandSearch>> {
  const parsed = searchSchema.safeParse({ q, seq })
  if (!parsed.success) return err(SAFE_MESSAGES.invalid)
  return readAs(async () => {
    const text = parsed.data.q.trim()
    if (text.length < 3) return { seq: parsed.data.seq, groups: [] }
    const started = Date.now()
    try {
      return {
        seq: parsed.data.seq,
        groups: [{ key: 'attachments', label: 'Attachments', hits: await searchAttachments(text) }],
      }
    } catch (e) {
      // Board 211 "slow": the 3 s budget ran out; records and emails are already on screen.
      if (!/statement timeout|canceling statement/i.test(String(e))) throw e
      Sentry.addBreadcrumb({
        category: 'search.slow',
        message: 'attachments',
        data: { ms: Date.now() - started },
      })
      return {
        seq: parsed.data.seq,
        groups: [
          {
            key: 'attachments',
            label: 'Attachments',
            hits: [
              {
                id: 'attachments-slow',
                title: 'Looking inside attachments took too long.',
                sub: 'Record and email results are shown. Try again on the search page.',
                href: `/search?q=${encodeURIComponent(text)}`,
              },
            ],
          },
        ],
      }
    }
  })
}

/** A question (S31-T02): the typed query the Assistant chose, run by code, with its plain-words query. */
export async function askCommand(q: string): Promise<Result<Answer>> {
  const parsed = z.string().trim().min(3).max(300).safeParse(q)
  if (!parsed.success) return err(SAFE_MESSAGES.invalid)
  return readAs((user) => answerQuestion(parsed.data, user))
}

// Notifications moved to ../notifications.ts (S30-T01).

// The Assistant panel's read moved to ../assistant-panel.ts (S06-T08).

// ── Help (S06 surface; S35 fills it) ──────────────────────────────────────────────────────────────────

export interface HelpArticleRow {
  slug: string
  title: string
  minutes: number
}

const pathSchema = z.string().startsWith('/').max(300)

/** "On this page" articles for a pathname. S02: none. S35 reads `help_article.page_keys`. */
export async function getHelpForPage(pathname: string): Promise<Result<HelpArticleRow[]>> {
  if (!pathSchema.safeParse(pathname).success) return err(SAFE_MESSAGES.invalid)
  return read(() => [])
}
