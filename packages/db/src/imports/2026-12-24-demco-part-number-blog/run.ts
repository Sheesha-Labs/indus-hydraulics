/**
 * DEMCO part-number article wave (2026-12-24). Six articles, one per group of part numbers Indus
 * handles, linking the part-number listings in `data/catalogue-demco-pn-*`:
 * DM 7500 repair kits, 3 in and 4 in DM 7500 spares, weld-end DM valves, NE-C wafer and lug valves,
 * aluminium-bronze and marine valves, NE-D dry-bulk valves.
 *
 * Figures come from the maker catalogues (gate-style 2020, legacy numbers 2015, butterfly 2018).
 * Load AFTER the products, because the articles embed their SKUs.
 *
 *   tsx src/imports/2026-12-24-demco-part-number-blog/run.ts --dry-run
 *   tsx src/imports/2026-12-24-demco-part-number-blog/run.ts --publish
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { db } from '../../index'
import { runBlogArticleImport } from '../blog-article-import'
import { ARTICLES } from './articles'

const DRY_RUN = process.argv.includes('--dry-run')
const PUBLISH = process.argv.includes('--publish')

async function main(): Promise<void> {
  if (!DRY_RUN && !PUBLISH) {
    console.error('Pass --dry-run or --publish.')
    process.exitCode = 1
    return
  }
  await runBlogArticleImport({
    articles: ARTICLES,
    dryRun: DRY_RUN,
    status: 'published',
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
