import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EMPTY_KEY_LIST, PAGE_KEYS, TIP_KEYS, emptySlug, tipSlug } from '@indus/ops-core'
import { PrismaClient } from '@indus/ops-db'
import { afterAll, describe, expect, it } from 'vitest'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S35-T05 coverage against the seeded local database: every empty state and tip has its copy row, every page key
 * has at least one how-to, and the content seeds are idempotent and never overwrite a console edit. Skips
 * without a local DB.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const MIGRATIONS = join(
  import.meta.dir,
  '..',
  '..',
  '..',
  '..',
  '..',
  'packages',
  'ops-db',
  'migrations'
)
const SEEDS = readdirSync(MIGRATIONS)
  .filter((f) => /_ops_s35_(empty_state_copy|tip_copy|help_howto_articles)\.sql$/.test(f))
  .map((f) => {
    const sql = readFileSync(join(MIGRATIONS, f), 'utf8')
    const m = sql.match(
      /INSERT INTO "ops"\."help_article"[\s\S]*?ON CONFLICT \("slug"\) DO NOTHING;/
    )
    return m![0]
  })

describe.skipIf(!DB_URL)('help content coverage (S35-T05)', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })

  afterAll(async () => {
    await su.$disconnect()
  })

  it('three content seeds are found', () => expect(SEEDS).toHaveLength(3))

  it('every empty state and every tip has a published row', async () => {
    const rows = await su.helpArticle.findMany({
      where: { published: true, kind: { in: ['empty_state', 'tip'] } },
      select: { slug: true },
    })
    const have = new Set(rows.map((r) => r.slug))
    for (const k of EMPTY_KEY_LIST) expect(have.has(emptySlug(k)), k).toBe(true)
    for (const k of TIP_KEYS) expect(have.has(tipSlug(k)), k).toBe(true)
  })

  it('every page key has at least one how-to', async () => {
    const rows = await su.helpArticle.findMany({
      where: { published: true, kind: 'how_to' },
      select: { pageKeys: true },
    })
    const have = new Set(rows.flatMap((r) => r.pageKeys))
    const missing = PAGE_KEYS.filter((k) => !have.has(k))
    expect(missing).toEqual([])
  })

  it('re-running the seeds adds nothing and keeps an edit', async () => {
    const before = await su.helpArticle.count()
    const slug = 'connect-a-mailbox'
    const original = await su.helpArticle.findUniqueOrThrow({
      where: { slug },
      select: { body: true },
    })
    await su.helpArticle.update({ where: { slug }, data: { body: 'Edited in the console.' } })
    try {
      for (const sql of SEEDS) await su.$executeRawUnsafe(sql)
      expect(await su.helpArticle.count()).toBe(before)
      expect((await su.helpArticle.findUniqueOrThrow({ where: { slug } })).body).toBe(
        'Edited in the console.'
      )
    } finally {
      await su.helpArticle.update({ where: { slug }, data: { body: original.body } })
    }
  })
})
