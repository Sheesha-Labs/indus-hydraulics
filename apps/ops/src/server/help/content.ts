import 'server-only'
import { opsDb } from '@indus/ops-db'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'
import { opsTags } from '../../lib/ops-cache-tags'

/**
 * Help content (S35): every published empty state, tip and how-to in one read, kept across requests under the
 * `ops:help-content` tag (purged by the help content editor, S35-T05) and deduped within a request. Copy lives
 * in `help_article`; the registries in code are fallbacks only.
 */
export interface HelpEntry {
  slug: string
  title: string
  body: string
  pageKeys: string[]
  position: number
  signoffStatus: string
}

export interface HelpContent {
  emptyStates: Record<string, HelpEntry>
  tips: Record<string, HelpEntry>
  howTos: HelpEntry[]
}

const read = unstable_cache(
  async (): Promise<HelpContent> => {
    const rows = await opsDb.helpArticle.findMany({
      where: { published: true, kind: { in: ['empty_state', 'tip', 'how_to'] } },
      select: {
        slug: true,
        kind: true,
        title: true,
        body: true,
        pageKeys: true,
        position: true,
        signoffStatus: true,
      },
      orderBy: [{ position: 'asc' }, { title: 'asc' }],
    })
    const out: HelpContent = { emptyStates: {}, tips: {}, howTos: [] }
    for (const { kind, ...r } of rows) {
      if (kind === 'empty_state') out.emptyStates[r.slug] = r
      else if (kind === 'tip') out.tips[r.slug] = r
      else out.howTos.push(r)
    }
    return out
  },
  ['ops-help-content'],
  { tags: [opsTags.help] }
)

export const getHelpContent = cache(async (): Promise<HelpContent> => {
  try {
    return await read()
  } catch (e) {
    // Help copy never takes a page down: the registries' fallbacks render instead.
    console.error('help content read failed', e)
    return { emptyStates: {}, tips: {}, howTos: [] }
  }
})
