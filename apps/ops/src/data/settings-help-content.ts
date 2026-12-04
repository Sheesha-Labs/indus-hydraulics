import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Settings › Help and tips (S35-T05): every help article of one kind — how-tos, tips or empty-state copy — for
 * the editor, with its sign-off state and version.
 */
export const HELP_KINDS = ['how_to', 'tip', 'empty_state'] as const
export type HelpKind = (typeof HELP_KINDS)[number]

export interface HelpContentRow {
  slug: string
  kind: HelpKind
  title: string
  body: string
  pageKeys: string[]
  published: boolean
  awaiting: boolean
  version: number
}

export async function getHelpContentRows(kind: HelpKind): Promise<HelpContentRow[]> {
  const rows = await opsDb.helpArticle.findMany({
    where: { kind },
    orderBy: [{ position: 'asc' }, { title: 'asc' }],
    select: {
      slug: true,
      title: true,
      body: true,
      pageKeys: true,
      published: true,
      signoffStatus: true,
      version: true,
    },
  })
  return rows.map(({ signoffStatus, ...r }) => ({ ...r, kind, awaiting: signoffStatus === 'awaiting' }))
}
