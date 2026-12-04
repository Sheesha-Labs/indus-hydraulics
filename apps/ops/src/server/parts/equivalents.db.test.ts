import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 165 on the local database (S29-T04): a website cross-reference shows as an equivalent with source Website
 * and reading it inserts nothing; an Ops not-equivalent overrides it; a proposed pair is decided; a spelling variant's
 * history merges into the survivor (the Owner only) and the undo puts every row back.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const eq = await import('./equivalents')

describe.skipIf(!DB_URL)('equivalents · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-5)
  const owner = { id: '', role: 'owner' as const }
  const helper = { id: '', role: 'helper' as const }
  const ids = {
    competitor: '',
    ours: '',
    p1: '',
    p2: '',
    pair: '',
    survivor: '',
    variant: '',
    alias: '',
  }
  const existing: string[] = []

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    helper.id = owner.id
    // The neutral catalogue fixture: competitor SM10012 cross-references our product EX100 / variant EX10012.
    const upsert = async (partNo: string, norm: string) => {
      const found = await opsDb.part.findFirst({
        where: { partNoNorm: norm, brand: '' },
        select: { id: true },
      })
      if (found) {
        existing.push(found.id)
        return found.id
      }
      return (await opsDb.part.create({ data: { partNo, partNoNorm: norm }, select: { id: true } }))
        .id
    }
    ids.competitor = await upsert('SM-10012', 'SM10012')
    ids.ours = await upsert('EX-10012', 'EX10012')
    const mk = async (partNo: string, brand = '') =>
      (
        await opsDb.part.create({
          data: { partNo, partNoNorm: partNo.toUpperCase().replace(/[^A-Z0-9]/g, ''), brand },
          select: { id: true },
        })
      ).id
    ids.p1 = await mk(`EQA${stamp}`)
    ids.p2 = await mk(`EQB${stamp}`)
    const [a, b] = ids.p1 < ids.p2 ? [ids.p1, ids.p2] : [ids.p2, ids.p1]
    ids.pair = (
      await opsDb.partEquivalence.create({
        data: {
          partAId: a,
          partBId: b,
          relation: 'equivalent',
          status: 'proposed',
          source: 'learned',
        },
        select: { id: true },
      })
    ).id
    ids.survivor = await mk(`MRG${stamp}-C3`, 'Example')
    ids.variant = await mk(`MRG${stamp} C3`)
    ids.alias = (
      await opsDb.partAlias.create({
        data: {
          partId: ids.variant,
          text: `mrg${stamp}/c3`,
          norm: `MRG${stamp}C3X`,
          source: 'seen',
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    const mine = [ids.p1, ids.p2, ids.survivor, ids.variant]
    const all = [...mine, ids.competitor, ids.ours]
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.part_equivalence WHERE "partAId" = ANY($1::uuid[]) OR "partBId" = ANY($1::uuid[])`,
        all
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.part_alias WHERE "partId" = ANY($1::uuid[])`, mine)
      await t.$executeRawUnsafe(`DELETE FROM ops.part_stat WHERE "partId" = ANY($1::uuid[])`, all)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectType" = 'part' AND "subjectId" = ANY($1::uuid[])`,
        all
      )
      const created = all.filter((id) => !existing.includes(id))
      await t.$executeRawUnsafe(`DELETE FROM ops.part WHERE id = ANY($1::uuid[])`, created)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('shows the website cross-reference without copying it; an Ops decision overrides it', async () => {
    const before = await opsDb.partEquivalence.count()
    const list = await eq.getEquivalents(ids.competitor)
    expect(list).toContainEqual(
      expect.objectContaining({ otherId: ids.ours, origin: 'website', relation: 'alternative' })
    )
    expect(await opsDb.partEquivalence.count()).toBe(before)
    await eq.overrideWebsitePair(owner, {
      partAId: ids.competitor,
      partBId: ids.ours,
      relation: 'not_equivalent',
    })
    const after = await eq.getEquivalents(ids.competitor)
    expect(after.find((p) => p.otherId === ids.ours)).toMatchObject({
      relation: 'not_equivalent',
      origin: 'manual',
      overridesWebsite: true,
    })
  })

  it('decides a proposed pair', async () => {
    const page = await eq.equivalentsPage()
    expect(page.toDecide.some((p) => p.id === ids.pair)).toBe(true)
    await expect(
      eq.decidePair(owner, { id: ids.pair, relation: null, reason: null })
    ).rejects.toThrow(/why/)
    await eq.decidePair(owner, { id: ids.pair, relation: 'alternative', reason: null })
    expect(
      await opsDb.partEquivalence.findUniqueOrThrow({ where: { id: ids.pair } })
    ).toMatchObject({
      status: 'accepted',
      relation: 'alternative',
    })
  })

  it('merges a spelling variant into the survivor (the Owner only) and undoes it', async () => {
    await expect(
      eq.mergePartHistory(helper, { survivorId: ids.survivor, mergedId: ids.variant })
    ).rejects.toThrow(/Only the Owner/)
    await eq.mergePartHistory(owner, { survivorId: ids.survivor, mergedId: ids.variant })
    expect(await opsDb.part.findUniqueOrThrow({ where: { id: ids.variant } })).toMatchObject({
      mergedIntoId: ids.survivor,
    })
    expect((await opsDb.partAlias.findUniqueOrThrow({ where: { id: ids.alias } })).partId).toBe(
      ids.survivor
    )
    await eq.undoMerge(owner, ids.variant)
    expect(await opsDb.part.findUniqueOrThrow({ where: { id: ids.variant } })).toMatchObject({
      mergedIntoId: null,
      archivedAt: null,
    })
    expect((await opsDb.partAlias.findUniqueOrThrow({ where: { id: ids.alias } })).partId).toBe(
      ids.variant
    )
  })
})
