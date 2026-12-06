/**
 * Frac iron & flowline (2026-12-06): the `frac-iron-flowline` hub and 14 articles on TechnipFMC Weco, Chiksan
 * and Coflexip flowline equipment — swivel styles, Longsweep vs TripleStep, union figures for 15K/20K iron,
 * pup joints, ULT plug valves, check valves, -LT and sour gas iron, flow velocity, inspection, butterfly
 * valves, Coflexip pipe and part-number decoding.
 *
 * Facts come from TechnipFMC's Flowline products and services catalogue (2018) as loaded in
 * `data/catalogue-technipfmc-*`. No "authorised" wording for TechnipFMC. Load after those catalogues.
 *
 *   tsx src/imports/2026-12-06-blog-frac-iron-flowline/run.ts --dry-run
 *   tsx src/imports/2026-12-06-blog-frac-iron-flowline/run.ts --publish
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { Prisma } from '@prisma/client'
import { BlogBlocksSchema } from '@indus/domain'

import { db } from '../../index'
import { runBlogArticleImport } from '../blog-article-import'
import { FRAC_IRON_CATEGORY as CATEGORY } from './category'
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
