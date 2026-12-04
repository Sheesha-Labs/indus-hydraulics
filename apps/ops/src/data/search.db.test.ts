import { canonicalise, fromSearchRecord } from '@indus/ops-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../server/mail-send/testing/fixture'

/**
 * Board 209 on the local database (S31-T03): records filtered by type and client with a counted summary; a Helper
 * without margins never sees a sensitive row; saved searches store canonical params and reopen without a model
 * call.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const { searchRecordsPage, savedSearches } = await import('./search')

describe.skipIf(!DB_URL)('search page · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { client: '', doc: '' }
  const owner = {
    id: '',
    email: 'o@example.test',
    name: 'Owner',
    initials: 'O',
    role: 'owner' as const,
    canSeeMargins: true,
    canSendSupplierMail: true,
    canEditChaserRules: true,
  }
  const helper = { ...owner, role: 'helper' as const, canSeeMargins: false }

  beforeAll(async () => {
    owner.id = (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id
    ids.client = (
      await opsDb.company.create({
        data: { name: `Quillon Example Works ${stamp}`, isClient: true },
        select: { id: true },
      })
    ).id
    // A sensitive row (a cost export would be one): only the Owner sees it.
    await su.$executeRawUnsafe(
      `UPDATE ops.search_document SET sensitive = true WHERE "recordId" = $1::uuid`,
      ids.client
    )
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.saved_search WHERE name LIKE $1`, `%${stamp}%`)
      await t.$executeRawUnsafe(`DELETE FROM ops.search_document WHERE "recordId" = $1::uuid`, ids.client)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.client)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('filters by type and counts the result', async () => {
    const page = await searchRecordsPage(fromSearchRecord({ q: `Quillon Example Works ${stamp}`, type: 'company' }), owner)
    expect(page.rows.map((r) => r.href)).toContain(`/clients/${ids.client}`)
    expect(page.summary).toMatch(/^1 company$/)
    const none = await searchRecordsPage(fromSearchRecord({ q: `Quillon Example Works ${stamp}`, type: 'order' }), owner)
    expect(none.total).toBe(0)
  })

  it('keeps a sensitive row from a Helper without margins', async () => {
    const p = fromSearchRecord({ q: `Quillon Example Works ${stamp}` })
    expect((await searchRecordsPage(p, helper)).rows.some((r) => r.href.endsWith(ids.client))).toBe(false)
    expect((await searchRecordsPage(p, owner)).rows.some((r) => r.href.endsWith(ids.client))).toBe(true)
  })

  it('reopens a saved search from its canonical params, with no model call', async () => {
    const params = fromSearchRecord({ q: 'bearings', type: ['order', 'enquiry'] })
    const before = await opsDb.aiCall.count()
    await opsDb.savedSearch.create({
      data: {
        userId: owner.id,
        name: `Saved ${stamp}`,
        queryText: 'bearings',
        structured: { params: JSON.parse(canonicalise(params)), query: 'q=bearings&type=enquiry&type=order' },
      },
    })
    const rows = await savedSearches(owner.id)
    const mine = rows.find((r) => r.name === `Saved ${stamp}`)!
    const reopened = fromSearchRecord(
      Object.fromEntries([...new URLSearchParams(mine.href.split('?')[1])].reduce((m, [k, v]) => {
        const cur = m.get(k)
        m.set(k, cur === undefined ? v : Array.isArray(cur) ? [...cur, v] : [cur, v])
        return m
      }, new Map<string, string | string[]>()))
    )
    expect(canonicalise(reopened)).toBe(canonicalise(params))
    await searchRecordsPage(reopened, owner)
    expect(await opsDb.aiCall.count()).toBe(before)
  })
})
