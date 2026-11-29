/**
 * Interchangeable oilfield valves (2026-11-29): the `interchangeable-oilfield-valves` hub and six articles on
 * the O'Drill MCM ranges — DEMCO DM and OTECO Model 72-type gate valves, DEMCO and Cameron/OTECO-type shear
 * relief valves, Cameron and Retsco Type B and C reset relief valves, Baker-type float valves, and a buying
 * guide. Indus Hydraulics is an authorised O'Drill MCM distributor.
 *
 * Facts come from O'Drill MCM's nine brochures and odrillmcm.com, as loaded in `data/catalogue-odrill-mcm`.
 * Interchange is stated only as O'Drill MCM publishes it, family by family; no API monogram or NACE claim.
 * Load AFTER that catalogue (the importer rejects unknown SKUs) and after the `/interchangeable-valves` route
 * is deployed — every article links to it.
 *
 * Category first: `runBlogArticleImport` validates every article's `categorySlug` against the live table.
 *
 *   tsx src/imports/2026-11-29-blog-interchangeable-valves/run.ts --dry-run
 *   tsx src/imports/2026-11-29-blog-interchangeable-valves/run.ts --publish
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { Prisma } from '@prisma/client'
import { BlogBlocksSchema } from '@indus/domain'

import { db } from '../../index'
import { runBlogArticleImport } from '../blog-article-import'
import { INTERCHANGEABLE_VALVES_CATEGORY as CATEGORY } from './category'
import { ARTICLES } from './articles'

const DRY_RUN = process.argv.includes('--dry-run')
const PUBLISH = process.argv.includes('--publish')

async function upsertCategory(): Promise<boolean> {
  const parsed = BlogBlocksSchema.safeParse(CATEGORY.bodyBlocks)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      console.error(`[category] bodyBlocks.${issue.path.join('.')}: ${issue.message}`)
    }
    throw new Error('category body failed validation')
  }
  const exists = await db.blogCategory.findUnique({ where: { slug: CATEGORY.slug }, select: { id: true } })
  if (DRY_RUN) {
    console.log(`[dry-run] category ${CATEGORY.slug} — ${parsed.data.length} blocks — ${exists ? 'exists' : 'would be created'}`)
    return Boolean(exists)
  }
  const { bodyBlocks: _seedBlocks, ...fields } = CATEGORY
  const stored = JSON.parse(JSON.stringify(parsed.data)) as Prisma.InputJsonValue
  await db.blogCategory.upsert({
    where: { slug: CATEGORY.slug },
    update: { ...fields, bodyBlocks: stored },
    create: { ...fields, bodyBlocks: stored },
  })
  console.log(`  ✓ /blog/c/${CATEGORY.slug} (category)`)
  return true
}

async function main(): Promise<void> {
  // A bare re-run applies `draft` on update; refuse rather than silently unpublish.
  if (!DRY_RUN && !PUBLISH) {
    const live = await db.blogPost.findMany({
      where: { slug: { in: ARTICLES.map((a) => a.slug) }, status: 'published' },
      select: { slug: true },
    })
    if (live.length > 0) {
      console.error('Refusing to run: these articles are already published. Re-run with --publish or --dry-run.')
      process.exitCode = 1
      return
    }
  }

  const categoryExists = await upsertCategory()
  if (DRY_RUN && !categoryExists) {
    console.log('[dry-run] category not created yet — expect "unknown blog category" for every article below')
  }
  await runBlogArticleImport({
    articles: ARTICLES,
    dryRun: DRY_RUN,
    status: PUBLISH ? 'published' : 'draft',
    keepSeedFigures: true,
  })
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err)
      process.exitCode = 1
    })
    .finally(() => db.$disconnect())
}
