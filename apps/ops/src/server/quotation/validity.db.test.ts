import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 65 on the local database (S23-T05): a supplier price that lapses before ours shows in the gap; asking to
 * extend requests one #23 card per short supplier (never the client); validity per line prints on the document and
 * answers the lapse; a supplier's answer extends the date and keeps the original; #23's draft names the supplier's
 * quote and parts and no client.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const requests: Array<{ actionKey: string; subjectId: string; sourceVersion: string | number }> = []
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
vi.mock('../assistant/request', () => ({
  requestAction: async (r: {
    actionKey: string
    subjectId: string
    sourceVersion: string | number
  }) => {
    requests.push(r)
    return 'id'
  },
}))

const v = await import('./validity')
const hold = (await import('../assistant/actions/ask-price-hold')).default

describe.skipIf(!DB_URL)('price expiry and holds · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', quotation: '', quote: '', owner: '' }
  const ourUntil = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  const theirs = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10)

  beforeAll(async () => {
    ids.owner = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2099-3${stamp}`,
          title: 'Validity fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'pricing',
          lines: {
            create: [
              {
                no: 1,
                description: 'Seal kit',
                qty: new Prisma.Decimal(20),
                uom: 'EA',
                status: 'quoted',
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
    const sq = await opsDb.supplierQuote.create({
      data: {
        enquiryId: ids.enquiry,
        supplierId: supplier.id,
        supplierRef: `SQ-${stamp}`,
        quoteDate: new Date(),
        status: 'confirmed',
        currency: 'EUR',
        fxRateToAed: new Prisma.Decimal('4.0'),
        validUntil: new Date(`${theirs}T00:00:00Z`),
        receivedAt: new Date(),
        lines: {
          create: [
            {
              offeredPartNo: 'SK-20',
              offeredDescription: 'Seal kit, NBR',
              unitPrice: new Prisma.Decimal(40),
            },
          ],
        },
      },
      select: { id: true, lines: { select: { id: true } } },
    })
    ids.quote = sq.id
    ids.quotation = (
      await opsDb.quotation.create({
        data: {
          enquiryId: ids.enquiry,
          clientId: client.id,
          currency: 'USD',
          vatTreatment: 'export_zero_rated',
          status: 'draft',
          validUntil: new Date(`${ourUntil}T00:00:00Z`),
          lines: {
            create: [
              {
                position: 1,
                lineNo: 1,
                description: 'Seal kit',
                qty: new Prisma.Decimal(20),
                uom: 'EA',
                rate: new Prisma.Decimal(52),
                status: 'priced',
                sourceQuoteLineId: sq.lines[0]!.id,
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
        `DELETE FROM ops.quotation_line WHERE "quotationId" IN (SELECT id FROM ops.quotation WHERE "enquiryId" = $1::uuid)`,
        `DELETE FROM ops.quotation WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.supplier_quote_line WHERE "quoteId" IN (SELECT id FROM ops.supplier_quote WHERE "enquiryId" = $1::uuid)`,
        `DELETE FROM ops.supplier_quote WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.enquiry)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" = $1::uuid`,
        ids.quotation
      )
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('shows the gap and asks the short supplier, never the client', async () => {
    const view = (await v.validityView(ids.quotation))!
    expect(view.gap.short).toHaveLength(1)
    expect(view.gap.short[0]).toMatchObject({
      supplierQuoteId: ids.quote,
      status: 'short',
      gapDays: 20,
    })
    expect(view.sentence).toMatch(/prices on 1 of its 1 priced lines expire earlier/)
    requests.length = 0
    expect(await v.requestHolds(ids.quotation, { requestedById: ids.owner })).toBe(1)
    expect(requests).toEqual([
      expect.objectContaining({
        actionKey: 'ask_price_hold',
        subjectId: ids.quote,
        sourceVersion: `hold:${ourUntil}`,
      }),
    ])
  })

  it('drafts #23 with the supplier’s quote and parts, and no client name', async () => {
    const input = (
      await hold.gather({
        request: { subjectId: ids.quote, sourceVersion: `hold:${ourUntil}` } as never,
      })
    ).input
    const p = await hold.propose(input, {} as never)
    if (!p.ok) throw new Error('propose failed')
    expect(p.out.body).toContain(`SQ-${stamp}`)
    expect(p.out.body).toContain('- SK-20 · Seal kit, NBR')
    expect(p.out.hits).toEqual([])
    const ver = await hold.verify(p.out, input)
    // No RFQ thread in the fixture: it cannot go as drafted.
    expect(ver.confidence).toBe('unsure')
  })

  it('validity per line prints on the document and answers the lapse', async () => {
    const q = await opsDb.quotation.findUniqueOrThrow({
      where: { id: ids.quotation },
      select: { version: true },
    })
    await v.setPerLineValidity(ids.quotation, q.version, { id: ids.owner })
    const note = await v.perLineValidityNote(ids.quotation)
    expect(note).toMatch(/^Prices for line 1 valid until /)
    expect((await v.validityView(ids.quotation))!.validityMode).toBe('per_line')
  })

  it('a supplier’s answer extends the date and keeps the original', async () => {
    const later = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10)
    await v.recordHoldOutcome(
      { id: ids.owner },
      { supplierQuoteId: ids.quote, outcome: 'extended', until: later }
    )
    const sq = await opsDb.supplierQuote.findUniqueOrThrow({
      where: { id: ids.quote },
      select: { validUntil: true, validUntilOriginal: true, holdStatus: true },
    })
    expect(sq.holdStatus).toBe('extended')
    expect(sq.validUntil!.toISOString().slice(0, 10)).toBe(later)
    expect(sq.validUntilOriginal!.toISOString().slice(0, 10)).toBe(theirs)
    expect((await v.validityView(ids.quotation))!.gap.short).toEqual([])
  })
})
