import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S23-T03 on the local database: a line sent "Price to follow" becomes To follow; the clock dates its give-up 10
 * working days on; "5 more working days" moves it and counts; a captured price is sent as a supplementary (new
 * quotation of kind supplementary, only the line to follow) and, once sent, the line is Quoted.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))
const priced: Array<{ quotationId: string; lineIds: readonly string[] }> = []
vi.mock('../pricing/price-quotation', () => ({
  priceQuotation: async (
    _e: string,
    _by: unknown,
    o: { target?: { quotationId: string; lineIds: readonly string[] } }
  ) => {
    if (o?.target) priced.push(o.target)
    return {}
  },
}))

const { onPartialSent, planGiveUp, extendLine, draftFollowUp, toFollowLines } =
  await import('./partial')

describe.skipIf(!DB_URL)('partial now, rest later · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', main: '', lines: [] as string[], quoteLine: '' }
  let owner = { id: '' }
  const sentAt = new Date('2026-11-26T08:00:00Z')

  beforeAll(async () => {
    owner = {
      id: (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id,
    }
    const client = await opsDb.company.findFirstOrThrow({ select: { id: true } })
    const e = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2099-5${stamp}`,
        title: 'Partial quotation fixture',
        clientId: client.id,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'pricing',
        lines: {
          create: [
            {
              no: 1,
              description: 'Gate valve 4 inch',
              qty: new Prisma.Decimal(2),
              uom: 'EA',
              status: 'quoted',
            },
            {
              no: 2,
              description: 'Seal kit',
              qty: new Prisma.Decimal(20),
              uom: 'EA',
              status: 'sourcing',
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
    })
    ids.enquiry = e.id
    ids.lines = e.lines.map((l) => l.id)
    ids.main = (
      await opsDb.quotation.create({
        data: {
          enquiryId: e.id,
          clientId: client.id,
          baseNumber: Number(`7${stamp}`),
          number: `INDUS/Q7${stamp}`,
          currency: 'USD',
          vatTreatment: 'export_zero_rated',
          status: 'sent',
          sentAt,
          lines: {
            create: [
              {
                enquiryLineId: ids.lines[0]!,
                position: 1,
                lineNo: 1,
                description: 'Gate valve 4 inch',
                qty: new Prisma.Decimal(2),
                uom: 'EA',
                rate: new Prisma.Decimal(900),
                status: 'priced',
              },
              {
                enquiryLineId: ids.lines[1]!,
                position: 2,
                lineNo: 2,
                description: 'Seal kit',
                qty: new Prisma.Decimal(20),
                uom: 'EA',
                status: 'price_to_follow',
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const sql of [
        `UPDATE ops.enquiry_line SET "selectedQuoteLineId" = NULL WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.supplier_quote_line WHERE "quoteId" IN (SELECT id FROM ops.supplier_quote WHERE "enquiryId" = $1::uuid)`,
        `DELETE FROM ops.supplier_quote WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.quotation_line WHERE "quotationId" IN (SELECT id FROM ops.quotation WHERE "enquiryId" = $1::uuid)`,
        `DELETE FROM ops.quotation WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('a line sent "Price to follow" becomes To follow and the clock dates its give-up', async () => {
    await opsDb.$transaction((tx) =>
      onPartialSent(
        tx,
        { id: ids.main, enquiryId: ids.enquiry, number: `INDUS/Q7${stamp}` },
        { kind: 'system' }
      )
    )
    const l2 = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: ids.lines[1]! },
      select: { status: true },
    })
    expect(l2.status).toBe('to_follow')
    const out = await planGiveUp(ids.lines[1]!, new Date('2026-11-27T08:00:00Z'))
    expect(out).toBe('dated')
    const dated = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: ids.lines[1]! },
      select: { giveUpAt: true },
    })
    // 10 UAE working days after Thursday 26 November (National Day holidays in between, from the local calendar).
    expect(dated.giveUpAt!.toISOString().slice(0, 10) > '2026-12-09').toBe(true)
    const rows = await toFollowLines(ids.enquiry, new Date('2026-11-27T08:00:00Z'))
    expect(rows).toHaveLength(1)
    expect(rows[0]!.clock).toMatch(/^Day 2 of \d+$/)
  })

  it('"5 more working days" moves the date and counts', async () => {
    const before = (
      await opsDb.enquiryLine.findUniqueOrThrow({
        where: { id: ids.lines[1]! },
        select: { giveUpAt: true },
      })
    ).giveUpAt!
    const out = await extendLine(owner, ids.lines[1]!, new Date('2026-11-27T08:00:00Z'))
    expect(out.extensions).toBe(1)
    expect(out.giveUpAt > before.toISOString().slice(0, 10)).toBe(true)
  })

  it('a captured price goes as a supplementary of only that line; sending it quotes the line', async () => {
    await expect(
      draftFollowUp(owner, { enquiryId: ids.enquiry, as: 'supplementary' })
    ).rejects.toThrow(/No line to follow has a price/)
    const supplier = await opsDb.company.findFirstOrThrow({ select: { id: true } })
    const sq = await opsDb.supplierQuote.create({
      data: {
        enquiryId: ids.enquiry,
        supplierId: supplier.id,
        status: 'confirmed',
        receivedAt: new Date(),
        currency: 'USD',
        lines: {
          create: [
            {
              enquiryLineId: ids.lines[1]!,
              unitPrice: new Prisma.Decimal(40),
              qtyOffered: new Prisma.Decimal(20),
            },
          ],
        },
      },
      select: { lines: { select: { id: true } } },
    })
    await opsDb.enquiryLine.update({
      where: { id: ids.lines[1]! },
      data: { selectedQuoteLineId: sq.lines[0]!.id },
    })
    const d = await draftFollowUp(owner, { enquiryId: ids.enquiry, as: 'supplementary' })
    const sup = await opsDb.quotation.findUniqueOrThrow({
      where: { id: d.quotationId },
      select: { kind: true, supplementaryOfId: true, status: true, number: true },
    })
    expect(sup).toEqual({
      kind: 'supplementary',
      supplementaryOfId: ids.main,
      status: 'draft',
      number: null,
    })
    expect(priced.at(-1)).toEqual({ quotationId: d.quotationId, lineIds: [ids.lines[1]] })
    // Asked again, the same draft.
    expect(
      (await draftFollowUp(owner, { enquiryId: ids.enquiry, as: 'supplementary' })).quotationId
    ).toBe(d.quotationId)
    // The supplementary prices the line and is sent: the line is Quoted.
    await opsDb.quotationLine.create({
      data: {
        quotationId: d.quotationId,
        enquiryLineId: ids.lines[1]!,
        position: 1,
        lineNo: 2,
        description: 'Seal kit',
        qty: new Prisma.Decimal(20),
        uom: 'EA',
        rate: new Prisma.Decimal(52),
        status: 'priced',
      },
    })
    await opsDb.$transaction((tx) =>
      onPartialSent(
        tx,
        { id: d.quotationId, enquiryId: ids.enquiry, number: 'INDUS/Q-sup' },
        { kind: 'system' }
      )
    )
    const l2 = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: ids.lines[1]! },
      select: { status: true, giveUpAt: true },
    })
    expect(l2).toEqual({ status: 'quoted', giveUpAt: null })
  })
})
