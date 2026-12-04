'use server'

import { PAGE_KEYS } from '@indus/ops-core'
import { revalidatePath, revalidateTag } from 'next/cache'
import { z } from 'zod'
import { writeAudit } from '../../../../../lib/audit'
import { defineAction, SafeError } from '../../../../../lib/define-action'
import { opsTags } from '../../../../../lib/ops-cache-tags'
import { settingSubjectId } from '../../../../../server/settings/subject-id'

/**
 * Settings › Help and tips (S35-T05). The Owner edits a how-to, tip or empty-state text; the version must be the
 * one opened, an Owner save confirms an awaiting row (ADR-28), and the help-content tag is purged so Help, tips
 * and empty states show the change without a deploy. Text only: no HTML; a tip may use {undo_minutes}.
 */
const PATH = '/settings/help-content'
const VARS: Record<string, readonly string[]> = {
  tip: ['undo_minutes'],
  how_to: [],
  empty_state: [],
}

function problemIn(kind: string, title: string, body: string): string | null {
  if (/<\/?[a-z!][^>]*>/i.test(`${title}\n${body}`))
    return 'Help text is plain words: remove the HTML tags.'
  const allowed = VARS[kind] ?? []
  for (const m of body.matchAll(/\{([^{}]*)\}/g))
    if (!allowed.includes(m[1]!))
      return `Unknown variable {${m[1]}}${allowed.length ? `: use ${allowed.map((v) => `{${v}}`).join(', ')}` : ''}.`
  if (/[{}]/.test(body.replace(/\{[^{}]*\}/g, ''))) return 'A brace is not closed.'
  return null
}

const saveSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,80}$/),
  title: z.string().trim().min(1, 'Write a title.').max(120),
  body: z.string().trim().min(1, 'Write the text.').max(4000),
  pageKeys: z.array(z.string().refine((k) => PAGE_KEYS.includes(k), 'Unknown page')).max(12),
  published: z.boolean(),
  version: z.number().int().min(0),
})

export const saveHelpArticleAction = defineAction({
  name: 'settings.help_content.save',
  schema: saveSchema,
  roles: ['owner'],
  handler: async (input, ctx) => {
    const out = await ctx.withTx(async (tx) => {
      const a = await tx.helpArticle.findUnique({
        where: { slug: input.slug },
        select: {
          kind: true,
          title: true,
          body: true,
          pageKeys: true,
          published: true,
          version: true,
          signoffStatus: true,
        },
      })
      if (!a) throw new SafeError('That article is no longer here.')
      const problem = problemIn(a.kind, input.title, input.body)
      if (problem) throw new SafeError(problem)
      const confirm = a.signoffStatus === 'awaiting'
      const { count } = await tx.helpArticle.updateMany({
        where: { slug: input.slug, version: input.version },
        data: {
          title: input.title,
          body: input.body,
          // Only how-tos are listed by page; tips and empty states keep the page they were seeded for.
          ...(a.kind === 'how_to' ? { pageKeys: input.pageKeys } : {}),
          published: input.published,
          version: { increment: 1 },
          updatedById: ctx.user.id,
          ...(confirm
            ? { signoffStatus: 'signed_off', signedOffById: ctx.user.id, signedOffAt: new Date() }
            : {}),
        },
      })
      if (count === 0)
        throw new SafeError(
          'Someone changed this article since you opened it. Reload to see their change.'
        )
      await writeAudit(tx, ctx.user.id, {
        subjectType: 'settings',
        subjectId: settingSubjectId(`help_article:${input.slug}`),
        kind: 'settings',
        field: 'help_article',
        before: { title: a.title, body: a.body, published: a.published, version: a.version },
        after: {
          title: input.title,
          body: input.body,
          published: input.published,
          version: input.version + 1,
        },
        note: confirm ? 'Edited and confirmed' : 'Edited',
      })
      return { version: input.version + 1, confirmed: confirm }
    })
    revalidateTag(opsTags.help, { expire: 0 })
    revalidatePath(PATH)
    return out
  },
})

export const confirmHelpArticleAction = defineAction({
  name: 'settings.help_content.confirm',
  schema: z.object({ slug: saveSchema.shape.slug, version: z.number().int().min(0) }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    await ctx.withTx(async (tx) => {
      const { count } = await tx.helpArticle.updateMany({
        where: { slug: input.slug, version: input.version, signoffStatus: 'awaiting' },
        data: {
          signoffStatus: 'signed_off',
          signedOffById: ctx.user.id,
          signedOffAt: new Date(),
          version: { increment: 1 },
        },
      })
      if (count === 0) throw new SafeError('That article is already confirmed or changed. Reload.')
      await writeAudit(tx, ctx.user.id, {
        subjectType: 'settings',
        subjectId: settingSubjectId(`help_article:${input.slug}`),
        kind: 'settings_signoff',
        field: 'help_article',
        after: { signoffStatus: 'signed_off' },
        note: 'Confirmed as written',
      })
    })
    revalidateTag(opsTags.help, { expire: 0 })
    revalidatePath(PATH)
    return { confirmed: true }
  },
})
