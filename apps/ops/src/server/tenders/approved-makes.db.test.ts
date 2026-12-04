import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The approved-make check on the local database (S32-T04): lines placed on a commodity by their words; listed, not
 * listed and excluded-automatically results written (an offer with no make is excluded only when a listed offer
 * covers the line); a re-run keeps a decision; a deviation needs a justification and prints on the register; an
 * exclusion clears a current pick and blocks a new one; asking for a listed make goes through the line path; a
 * second tender for the same buyer uses the remembered list.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const emitted: string[] = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string }) => void emitted.push(e.name),
  emitEvent: async (e: { name: string }) => (emitted.push(e.name), true),
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => 0 }))

const m = await import('./approved-makes')

describe.skipIf(!DB_URL)('approved-make check · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const owner = { id: '', role: 'owner' as const }
  const ids = {
    buyer: '',
    s1: '',
    s2: '',
    e1: '',
    e2: '',
    t1: '',
    t2: '',
    l1: '',
    l4: '',
    q1: '',
    q2: '',
  }
  const ql: Record<string, string> = {}

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    ids.buyer = (
      await opsDb.company.create({ data: { name: `Sample Buyer Co ${stamp}`, isClient: true } })
    ).id
    ids.s1 = (
      await opsDb.company.create({ data: { name: `Example Valve Co ${stamp}`, isSupplier: true } })
    ).id
    ids.s2 = (
      await opsDb.company.create({
        data: { name: `Sample Supplier GmbH ${stamp}`, isSupplier: true },
      })
    ).id
    const mk = async (n: number) =>
      (
        await opsDb.enquiry.create({
          data: {
            ref: `ENQ-2098-${stamp}${n}`,
            title: `Makes fixture ${n}`,
            clientId: ids.buyer,
            receivedVia: 'email',
            receivedAt: new Date(),
            stage: 'sourcing',
            isTender: true,
            lines: {
              create: [
                { no: 1, description: 'Ball bearing 6316 C3', qty: '40' },
                { no: 4, description: 'Limit switch, roller lever', qty: '6' },
              ],
            },
          },
          select: { id: true },
        })
      ).id
    ids.e1 = await mk(1)
    ids.e2 = await mk(2)
    const lines = await opsDb.enquiryLine.findMany({
      where: { enquiryId: ids.e1 },
      orderBy: { no: 'asc' },
    })
    ids.l1 = lines[0]!.id
    ids.l4 = lines[1]!.id
    const tender = async (e: string, n: number) =>
      (
        await opsDb.tender.create({
          data: {
            enquiryId: e,
            tenderRef: `TND/TEST/${stamp}${n}`,
            buyerCompanyId: ids.buyer,
            closingAt: new Date(Date.now() + 9 * 86_400_000),
          },
        })
      ).id
    ids.t1 = await tender(ids.e1, 1)
    ids.t2 = await tender(ids.e2, 2)
    for (const [commodity, make] of [
      ['bearings', 'Alpha Bearing Works'],
      ['bearings', 'Brightline'],
      ['limit switches', 'Delta Controls'],
    ] as const)
      await opsDb.approvedMake.create({
        data: {
          buyerId: ids.buyer,
          tenderId: ids.t1,
          commodity,
          make,
          lastTenderRef: `TND/TEST/${stamp}1`,
          sourcePage: 1,
        },
      })
    const quote = async (supplierId: string, rows: Array<[string, string | null]>) => {
      const q = await opsDb.supplierQuote.create({
        data: { enquiryId: ids.e1, supplierId, receivedAt: new Date(), status: 'confirmed' },
        select: { id: true },
      })
      for (const [lineId, make] of rows) {
        const l = await opsDb.supplierQuoteLine.create({
          data: { quoteId: q.id, enquiryLineId: lineId, offeredMake: make },
          select: { id: true },
        })
        ql[`${supplierId}:${lineId}`] = l.id
      }
      return q.id
    }
    ids.q1 = await quote(ids.s1, [
      [ids.l1, 'Cobalt Precision'],
      [ids.l4, 'Unbranded'],
    ])
    ids.q2 = await quote(ids.s2, [[ids.l4, 'Delta Controls LLC']])
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const e = [ids.e1, ids.e2]
      await t.$executeRawUnsafe(
        `DELETE FROM ops.approved_make_check WHERE "tenderId" = ANY($1::uuid[])`,
        [ids.t1, ids.t2]
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.approved_make WHERE "buyerId" = $1::uuid`,
        ids.buyer
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.deviation WHERE "enquiryLineId" = ANY($1::uuid[])`,
        [ids.l1, ids.l4]
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.line_selection WHERE "enquiryLineId" = ANY($1::uuid[])`,
        [ids.l1, ids.l4]
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_quote_line WHERE "quoteId" = ANY($1::uuid[])`,
        [ids.q1, ids.q2]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_quote WHERE id = ANY($1::uuid[])`, [
        ids.q1,
        ids.q2,
      ])
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.tender WHERE "enquiryId" = ANY($1::uuid[])`, e)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        [...e, ids.buyer, ids.s1, ids.s2]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = ANY($1::uuid[])`, e)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = ANY($1::uuid[])`, [
        ids.buyer,
        ids.s1,
        ids.s2,
      ])
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('places lines by their words and writes listed, not listed and excluded results', async () => {
    const input = await m.loadVendorInput(opsDb, ids.t1)
    expect(input.lines.map((l) => [l.no, l.commodity])).toEqual([
      [1, 'bearings'],
      [4, 'limit switches'],
    ])
    const counts = await opsDb.$transaction((tx) =>
      m.writeChecks(tx, input, m.computeChecks(input))
    )
    expect(counts).toEqual({ offers: 3, notListed: 1, excluded: 1, unknown: 0 })
    const rows = await opsDb.approvedMakeCheck.findMany({
      where: { tenderId: ids.t1 },
      orderBy: { offeredMake: 'asc' },
    })
    expect(rows.map((r) => [r.offeredMake, r.result])).toEqual([
      ['Cobalt Precision', 'not_listed'],
      ['Delta Controls LLC', 'listed'],
      ['Unbranded', 'excluded'],
    ])
    const unbranded = rows.find((r) => r.offeredMake === 'Unbranded')!
    expect(unbranded.coveredByCheckId).toBe(
      rows.find((r) => r.offeredMake === 'Delta Controls LLC')!.id
    )
  })

  it('a deviation needs a justification and lands on the register; a re-run keeps it', async () => {
    const c = await opsDb.approvedMakeCheck.findFirstOrThrow({
      where: { tenderId: ids.t1, offeredMake: 'Cobalt Precision' },
    })
    await expect(
      m.decideVendorCheck(c.id, { decision: 'deviate', justification: 'ok' }, owner)
    ).rejects.toThrow(/Say why/)
    await m.decideVendorCheck(
      c.id,
      { decision: 'deviate', justification: 'Same dimensions and load rating' },
      owner
    )
    const after = await opsDb.approvedMakeCheck.findUniqueOrThrow({ where: { id: c.id } })
    expect(after).toMatchObject({ decision: 'deviate', result: 'offered_as_alternative' })
    const dev = await opsDb.deviation.findUniqueOrThrow({ where: { id: after.deviationId! } })
    expect(dev).toMatchObject({
      field: 'make',
      status: 'accepted',
      offered: 'Cobalt Precision',
      asked: 'Alpha Bearing Works or Brightline',
    })
    expect(dev.printText).toMatch(/Same dimensions and load rating/)
    const input = await m.loadVendorInput(opsDb, ids.t1)
    await opsDb.$transaction((tx) => m.writeChecks(tx, input, m.computeChecks(input)))
    expect((await opsDb.approvedMakeCheck.findUniqueOrThrow({ where: { id: c.id } })).result).toBe(
      'offered_as_alternative'
    )
  })

  it('an exclusion clears a current pick and blocks a new one', async () => {
    const lineId = ids.l1
    const quoteLineId = ql[`${ids.s1}:${ids.l1}`]!
    await opsDb.lineSelection.create({
      data: {
        enquiryLineId: lineId,
        supplierQuoteLineId: quoteLineId,
        selectedBy: 'user',
        scenario: 'lowest_landed',
        isCurrent: true,
      },
    })
    const c = await opsDb.approvedMakeCheck.findFirstOrThrow({
      where: { tenderId: ids.t1, offeredMake: 'Cobalt Precision' },
    })
    await su.$executeRawUnsafe(
      `UPDATE ops.approved_make_check SET decision = NULL, result = 'not_listed' WHERE id = $1::uuid`,
      c.id
    )
    await m.decideVendorCheck(c.id, { decision: 'exclude' }, owner)
    expect(
      await opsDb.lineSelection.count({ where: { enquiryLineId: lineId, isCurrent: true } })
    ).toBe(0)
    expect(await opsDb.$transaction((tx) => m.excludedForTender(tx, quoteLineId))).toBe(true)
  })

  it('asking for a listed make goes through the line path to every supplier on the line', async () => {
    const c = await opsDb.approvedMakeCheck.findFirstOrThrow({
      where: { tenderId: ids.t1, offeredMake: 'Cobalt Precision' },
    })
    await su.$executeRawUnsafe(
      `UPDATE ops.approved_make_check SET decision = NULL, result = 'not_listed' WHERE id = $1::uuid`,
      c.id
    )
    emitted.length = 0
    const r = await m.decideVendorCheck(c.id, { decision: 'offer_approved_make' }, owner)
    expect(r.relayed).toBe(true)
    expect(emitted).toContain('ops/enquiry.lines.changed')
    expect(
      (await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: ids.l1 } })).specNotes
    ).toMatch(/Please quote Alpha Bearing Works or Brightline for item 1/)
  })

  it('a second tender for the buyer uses the remembered list', async () => {
    const input = await m.loadVendorInput(opsDb, ids.t2)
    expect(input.lists.map((l) => [l.commodity, l.rememberedFrom])).toEqual([
      ['bearings', `TND/TEST/${stamp}1`],
      ['limit switches', `TND/TEST/${stamp}1`],
    ])
  })
})
