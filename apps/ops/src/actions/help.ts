'use server'

import { err, ok, pageKeyFor, type Result } from '@indus/ops-core'
import * as Sentry from '@sentry/nextjs'
import { z } from 'zod'
import { requireOpsUser } from '../lib/access'
import type { OpsUser } from '../lib/access-core'
import { defineAction, SafeError } from '../lib/define-action'
import { isExpectedRefusal, SAFE_MESSAGES, safeMessage } from '../lib/safe-message'
import { askAvailability, askHelp, type HelpAnswer } from '../server/help/ask'
import { helpContact, messageHelper } from '../server/help/message-helper'
import {
  helpArticleBySlug,
  helpForPage,
  howTos,
  searchHelp,
  type HelpArticleView,
  type HelpSearchHit,
} from '../server/help/search'

/**
 * Help (S35-T04, board 227, shell S06). Read actions for the docked panel — the page's how-tos, search, one
 * article, Ask the Assistant — and one write: the Owner's message to the Helper. Nothing here edits a record.
 */
async function readAs<T>(run: (user: OpsUser) => T | Promise<T>): Promise<Result<T>> {
  try {
    const user = await requireOpsUser()
    return ok(await run(user))
  } catch (e) {
    if (!isExpectedRefusal(e)) Sentry.captureException(e)
    return err(safeMessage(e))
  }
}

const path = z.string().startsWith('/').max(300)

export interface HelpPanelData {
  pageKey: string | null
  onThisPage: HelpArticleView[]
  howTos: HelpArticleView[]
  ask: { ok: boolean; reason: string | null }
  /** The Helper's first name for "Message …" (Owner only; null for a Helper or when there is none). */
  contact: string | null
}

/** Everything the panel shows when it opens on a page: one round trip. */
export async function helpPanelData(pathname: string): Promise<Result<HelpPanelData>> {
  const p = path.safeParse(pathname)
  if (!p.success) return err(SAFE_MESSAGES.invalid)
  return readAs(async (user) => {
    const pageKey = pageKeyFor(p.data)
    const [onThisPage, list, ask, contact] = await Promise.all([
      pageKey ? helpForPage(pageKey) : Promise.resolve([]),
      howTos(4),
      askAvailability(),
      user.role === 'owner' ? helpContact() : Promise.resolve(null),
    ])
    return { pageKey, onThisPage, howTos: list, ask, contact: contact?.firstName ?? null }
  })
}

export async function searchHelpAction(q: string): Promise<Result<HelpSearchHit[]>> {
  const p = z.string().trim().min(2).max(200).safeParse(q)
  if (!p.success) return err(SAFE_MESSAGES.invalid)
  return readAs(() => searchHelp(p.data))
}

export async function helpArticle(slug: string): Promise<Result<HelpArticleView | null>> {
  const p = z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{0,80}$/)
    .safeParse(slug)
  if (!p.success) return err(SAFE_MESSAGES.invalid)
  return readAs(() => helpArticleBySlug(p.data))
}

export async function askHelpAction(question: string): Promise<Result<HelpAnswer>> {
  const p = z.string().trim().min(3).max(300).safeParse(question)
  if (!p.success) return err(SAFE_MESSAGES.invalid)
  return readAs((user) => askHelp(p.data, user))
}

export const messageHelperAction = defineAction({
  name: 'help.message',
  schema: z.object({
    text: z.string().trim().min(1).max(2000),
    pageUrl: path,
    recordRef: z.string().trim().max(60).nullish(),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    try {
      return await messageHelper(
        { text: input.text, pageUrl: input.pageUrl, recordRef: input.recordRef ?? null },
        { id: ctx.user.id, name: ctx.user.name }
      )
    } catch (e) {
      if (e instanceof Error && e.message === 'no_helper')
        throw new SafeError('There is no Helper to message yet. Add one in Settings › Team.')
      throw e
    }
  },
})
