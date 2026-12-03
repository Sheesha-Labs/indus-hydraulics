import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../server/mail-send/testing/fixture'

/**
 * Board 162 on the local database (S29-T01): every spelling of a part finds it first; the prefix tier surfaces the
 * sealed variant as its own part; a merged part never appears; the stats refresh writes part_stat once per part and
 * is idempotent.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

vi.mock('../lib/access', () => ({ requireOpsUser: async () => ({ id: 'u', role: 'owner' }) }))

const parts = await import('./parts')
const quick = await import('../actions/read/part-quick-look')
const stats = await import('../server/parts/stats')

describe.skipIf(!DB_URL)('parts index · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-5)
  const base = `TST${stamp}`
  const ids = { a: '', b: '', merged: '' }

  beforeAll(async () => {
    const mk = (partNo: string, description: string) =>
      opsDb.part.create({
        data: { partNo, partNoNorm: partNo.toUpperCase().replace(/[^A-Z0-9]/g, ''), description },
        select: { id: true },
      })
    ids.a = (await mk(`${base}-C3`, 'Deep groove ball bearing')).id
    ids.b = (await mk(`${base}-2RS-C3`, 'Deep groove ball bearing, sealed')).id
    ids.merged = (await mk(`${base} C3X`, 'Spelling variant')).id
    await opsDb.part.update({ where: { id: ids.merged }, data: { mergedIntoId: ids.a } })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.part_stat WHERE "partId" IN ($1::uuid, $2::uuid, $3::uuid)`,
        ids.a,
        ids.b,
        ids.merged
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.part WHERE id IN ($1::uuid, $2::uuid, $3::uuid)`,
        ids.a,
        ids.b,
        ids.merged
      )
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('finds the part first for every spelling; the sealed variant is its own row; merged parts are gone', async () => {
    for (const q of [`${base}-C3`, `${base}C3`, `${base} C3`, `${base.toLowerCase()}c3`]) {
      const r = await parts.searchParts({ q })
      expect(r.rows[0]!.id).toBe(ids.a)
      expect(r.rows[0]!.tier).toBe(0)
      expect(r.rows.some((x) => x.id === ids.merged)).toBe(false)
    }
    const prefix = await parts.searchParts({ q: `${base}` })
    expect(prefix.rows.map((r) => r.id)).toEqual(expect.arrayContaining([ids.a, ids.b]))
    expect(prefix.rows.find((r) => r.id === ids.b)!.tier).toBe(1)
    expect(prefix.counts.all).toBeGreaterThan(0)
  })

  it('refreshes the stats once per part, idempotently', async () => {
    expect(await stats.refreshPartStats([ids.a, ids.b])).toBe(2)
    expect(await stats.refreshPartStats([ids.a, ids.b])).toBe(2)
    const rows = await opsDb.partStat.findMany({ where: { partId: { in: [ids.a, ids.b] } } })
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.asked12m === 0 && r.onWebsite === false)).toBe(true)
    const batch = await stats.partBatch(null, 5)
    expect(batch.length).toBeLessThanOrEqual(5)
    expect(batch).not.toContain(ids.merged)
  })

  it('exports the view as CSV without margins', async () => {
    const r = await parts.searchParts({ q: `${base}-C3` })
    const csv = parts.partsCsv(r.rows)
    expect(csv.split('\n')[0]).not.toMatch(/margin/i)
    expect(csv).toContain(`${base}-C3`)
  })

  it('the quick look answers for a merged part with its survivor, and says when a part is unknown', async () => {
    const merged = await quick.getPartQuickLook({ partId: ids.merged })
    expect(merged.success && 'partNo' in merged.data && merged.data.partNo).toBe(`${base}-C3`)
    const unknown = await quick.getPartQuickLook({ partId: '00000000-0000-7000-8000-00000000abcd' })
    expect(unknown.success && 'unknown' in unknown.data).toBe(true)
    if (merged.success && 'partNo' in merged.data)
      expect(JSON.stringify(merged.data)).not.toMatch(/margin/i)
  })
})
