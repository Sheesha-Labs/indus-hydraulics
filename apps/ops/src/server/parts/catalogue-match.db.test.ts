import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 59 on the local database (S29-T06), against the neutral catalogue fixture (our product EX100 with variant
 * EX10012, cross-referenced from SM10012 as compatible): a variant number is proposed as matched (98%), a
 * cross-referenced competitor number goes to "to check" (75% < 80%), a line with nothing close is no match; saving
 * writes catalogue_match and the line's link in one transaction, and an unmatched part feeds the suggestions.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const cm = await import('./catalogue-match')

describe.skipIf(!DB_URL)('catalogue match · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-5)
  const owner = { id: '', role: 'owner' as const }
  const ids = { enquiry: '', ex: '', sm: '', odd: '', created: [] as string[] }

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const part = async (partNo: string, norm: string) => {
      const found = await opsDb.part.findFirst({
        where: { partNoNorm: norm, brand: '' },
        select: { id: true },
      })
      if (found) return found.id
      const id = (
        await opsDb.part.create({ data: { partNo, partNoNorm: norm }, select: { id: true } })
      ).id
      ids.created.push(id)
      return id
    }
    const exPart = await part('EX-10012', 'EX10012')
    const smPart = await part('SM-10012', 'SM10012')
    const oddPart = await part(`ODD${stamp}`, `ODD${stamp}`)
    const enq = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2090-1${stamp}`,
        title: 'Catalogue match fixture',
        clientId: client.id,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'sourcing',
        lines: {
          create: [
            { no: 1, description: 'Pressure gauge', qty: 2, partId: exPart },
            { no: 2, description: 'Competitor gauge', qty: 1, partId: smPart },
            { no: 3, description: `Nothing like it ${stamp}`, qty: 1, partId: oddPart },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
    })
    ids.enquiry = enq.id
    ;[ids.ex, ids.sm, ids.odd] = enq.lines.map((l) => l.id) as [string, string, string]
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.catalogue_match WHERE "enquiryLineId" IN (SELECT id FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid)`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.catalogue_suggestion WHERE "partId" = ANY($1::uuid[])`,
        ids.created
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(
        `UPDATE ops.part SET "catalogueProductId" = NULL WHERE id = ANY($1::uuid[])`,
        ids.created
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.part WHERE id = ANY($1::uuid[])`, ids.created)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('proposes matched, to check and no match from the catalogue views', async () => {
    const v = (await cm.matchLinesToCatalogue(ids.enquiry))!
    expect(v.available).toBe(true)
    const [ex, sm, odd] = v.lines
    expect(ex).toMatchObject({ status: 'matched' })
    expect(ex!.best).toMatchObject({ method: 'variant_exact', confidencePct: 98 })
    expect(sm).toMatchObject({ status: 'to_check' })
    expect(sm!.best).toMatchObject({ method: 'cross_ref', confidencePct: 75 })
    expect(odd).toMatchObject({ status: 'no_match', best: null })
    expect(JSON.stringify(v)).not.toMatch(/stock/i)
    expect((await cm.matchLinesToCatalogue(v.enquiryRef))!.lines).toHaveLength(3)
  })

  it('saves the decisions, links the line and feeds the suggestions', async () => {
    const v = (await cm.matchLinesToCatalogue(ids.enquiry))!
    await cm.saveCatalogueMatches(owner, {
      enquiryId: ids.enquiry,
      decisions: v.lines.map((l) => ({
        lineId: l.lineId,
        productId: l.status === 'matched' ? (l.best?.productId ?? null) : null,
        variantPartNo: l.status === 'matched' ? (l.best?.variantPartNo ?? null) : null,
        confidencePct: l.best?.confidencePct ?? null,
        method: l.best?.method ?? 'none',
        status: l.status === 'to_check' ? 'no_match' : l.status,
        ...(l.lineId === ids.odd ? { suggestAnyway: true } : {}),
      })),
    })
    expect(
      await opsDb.catalogueMatch.count({
        where: { enquiryLineId: { in: [ids.ex, ids.sm, ids.odd] } },
      })
    ).toBe(3)
    const line = await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: ids.ex } })
    expect(line.catalogueProductId).toBe(v.lines[0]!.best!.productId)
    expect(line.catalogueVariantPartNo).toBeTruthy()
    const odd = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: ids.odd },
      select: { partId: true },
    })
    expect(
      (await opsDb.catalogueSuggestion.findUniqueOrThrow({ where: { partId: odd.partId! } })).status
    ).toBe('suggested')
    const again = (await cm.matchLinesToCatalogue(ids.enquiry))!
    expect(again.kpis.alreadyLinked).toBe(1)
  })
})
