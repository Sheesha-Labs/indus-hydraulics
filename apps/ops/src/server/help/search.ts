import 'server-only'
import { opsDb, Prisma } from '@indus/ops-db'

/**
 * Help articles (S35-T04, board 227): the how-tos for a page, and full-text search over every published
 * article (title weighted above body), with a highlighted snippet. Read-only.
 */
export interface HelpArticleView {
  slug: string
  title: string
  body: string
  /** Reading time, at least one minute. */
  minutes: number
}

export interface HelpSearchHit extends HelpArticleView {
  snippet: string
  rank: number
}

const minutesOf = (body: string) => Math.max(1, Math.round(body.split(/\s+/).length / 200))

export async function helpForPage(pageKey: string): Promise<HelpArticleView[]> {
  const rows = await opsDb.helpArticle.findMany({
    where: { published: true, kind: 'how_to', pageKeys: { has: pageKey } },
    orderBy: [{ position: 'asc' }, { title: 'asc' }],
    select: { slug: true, title: true, body: true },
    take: 12,
  })
  return rows.map((r) => ({ ...r, minutes: minutesOf(r.body) }))
}

export async function howTos(limit = 8): Promise<HelpArticleView[]> {
  const rows = await opsDb.helpArticle.findMany({
    where: { published: true, kind: 'how_to' },
    orderBy: [{ position: 'asc' }, { title: 'asc' }],
    select: { slug: true, title: true, body: true },
    take: limit,
  })
  return rows.map((r) => ({ ...r, minutes: minutesOf(r.body) }))
}

export async function helpArticleBySlug(slug: string): Promise<HelpArticleView | null> {
  const r = await opsDb.helpArticle.findFirst({
    where: { slug, published: true },
    select: { slug: true, title: true, body: true },
  })
  return r ? { ...r, minutes: minutesOf(r.body) } : null
}

/** Full-text search over how-tos (websearch syntax), best first, at most 8, under a 2 s statement timeout. */
export async function searchHelp(q: string, limit = 8): Promise<HelpSearchHit[]> {
  const text = q.trim().slice(0, 200)
  if (!text) return []
  return opsDb.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '2s'`)
    const rows = await tx.$queryRaw<
      Array<{ slug: string; title: string; body: string; rank: number; snippet: string }>
    >(
      Prisma.sql`
        WITH q AS (SELECT websearch_to_tsquery('english', ${text}) AS q)
        SELECT a.slug, a.title, a.body, ts_rank(a."searchTsv", q.q)::float8 AS rank,
               ts_headline('english', a.body, q.q, 'MaxWords=24, MinWords=10, StartSel=**, StopSel=**') AS snippet
          FROM ops.help_article a, q
         WHERE a.published AND a.kind = 'how_to' AND a."searchTsv" @@ q.q
         ORDER BY rank DESC, a.position
         LIMIT ${limit}`
    )
    return rows.map((r) => ({ ...r, minutes: minutesOf(r.body) }))
  })
}
