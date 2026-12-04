import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 166 on the local database (S29-T05): the scan suggests a part asked often enough; a payload naming a supplier
 * is refused before sending; a 2xx stores the website's product id (drafted), a 4xx is final, a 5xx counts an
 * attempt; the status sync marks a product found in the catalogue view as published.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
process.env.OPS_WEBSITE_SUGGEST_URL = 'https://website.example/api/ops/catalogue-suggestion'
process.env.OPS_WEBSITE_SIGNING_SECRET = 'x'.repeat(40)
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const cs = await import('./catalogue-suggest')

describe.skipIf(!DB_URL)('catalogue suggestions · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-5)
  const ids = { part: '', dirty: '', supplier: '', productId: '' }

  beforeAll(async () => {
    ids.supplier = (
      await opsDb.company.create({
        data: { name: `Sample Supplier ${stamp} GmbH`, isSupplier: true },
        select: { id: true },
      })
    ).id
    const mk = async (partNo: string, description: string) => {
      const id = (
        await opsDb.part.create({
          data: {
            partNo,
            partNoNorm: partNo.replace(/[^A-Z0-9]/gi, '').toUpperCase(),
            description,
          },
          select: { id: true },
        })
      ).id
      await opsDb.partStat.create({
        data: { partId: id, asked6m: 7, clients6m: 4, asked12m: 9, clients12m: 5 },
      })
      return id
    }
    ids.part = await mk(`SUG${stamp}-1`, 'Pressure gauge 100 bar')
    ids.dirty = await mk(`SUG${stamp}-2`, `Gauge as sold by Sample Supplier ${stamp} GmbH`)
    ids.productId =
      (await opsDb.catalogueProduct.findFirst({ select: { id: true } }))?.id ?? 'missing'
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const parts = [ids.part, ids.dirty]
      await t.$executeRawUnsafe(
        `DELETE FROM ops.catalogue_suggestion WHERE "partId" = ANY($1::uuid[])`,
        parts
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.part_stat WHERE "partId" = ANY($1::uuid[])`, parts)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectType" = 'part' AND "subjectId" = ANY($1::uuid[])`,
        parts
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.part WHERE id = ANY($1::uuid[])`, parts)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.supplier)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const suggestionOf = (partId: string) =>
    opsDb.catalogueSuggestion.findUniqueOrThrow({ where: { partId } })

  it('suggests parts at the threshold and refuses a payload that names a supplier', async () => {
    await cs.scanSuggestions()
    expect((await suggestionOf(ids.part)).status).toBe('suggested')
    const dirty = await suggestionOf(ids.dirty)
    const post = vi.fn()
    expect(await cs.sendSuggestion(dirty.id, post)).toBe('blocked')
    expect(post).not.toHaveBeenCalled()
    expect((await suggestionOf(ids.dirty)).lastError).toMatch(/Names a supplier/)
  })

  it('signs the post; 2xx drafts, 4xx is final, 5xx counts an attempt', async () => {
    const s = await suggestionOf(ids.part)
    const fail5 = vi.fn(async () => ({ status: 503, json: async () => ({}) }))
    expect(await cs.sendSuggestion(s.id, fail5)).toBe('retry')
    expect((await suggestionOf(ids.part)).attempts).toBe(1)
    const fail4 = vi.fn(async () => ({ status: 400, json: async () => ({ error: 'invalid' }) }))
    expect(await cs.sendSuggestion(s.id, fail4)).toBe('refused')
    let seen: { headers: Record<string, string>; body: string } | null = null
    const ok = vi.fn(
      async (_u: string, init: { headers: Record<string, string>; body: string }) => {
        seen = init
        return { status: 202, json: async () => ({ productId: ids.productId, created: true }) }
      }
    )
    expect(await cs.sendSuggestion(s.id, ok)).toBe('drafted')
    expect(seen!.headers['x-ops-signature']).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.parse(seen!.body)).toMatchObject({
      suggestionId: s.id,
      evidence: { asks: 7, clients: 4 },
    })
    expect(seen!.body).not.toMatch(/Sample Supplier/)
    expect(await suggestionOf(ids.part)).toMatchObject({
      status: 'drafted',
      websiteProductId: ids.productId,
    })
  })

  it('marks a product found in the catalogue as published', async () => {
    const r = await cs.syncSuggestionStatuses()
    if (ids.productId === 'missing') return
    expect(r.published).toBeGreaterThanOrEqual(1)
    expect((await suggestionOf(ids.part)).status).toBe('published')
    expect(
      (await opsDb.part.findUniqueOrThrow({ where: { id: ids.part } })).catalogueProductId
    ).toBe(ids.productId)
  })
})
