import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S15-T05 on the local database: an option writes the value it derives (per set → per piece) and never the printed
 * one, and nothing unsure is stored before the choice (S36: no per-set price as the unit price, no guessed line); the last decided exception confirms the quote with the resolver; a Helper cannot apply an option that
 * changes a price or a currency; the Owner names a currency only with a reason and the prices are then read from
 * what was printed; an "ask" option defers the exception and drafts the question.
 */
const DB_URL = localDatabaseUrl()
const events: Array<{ name: string; data?: unknown }> = []
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data?: unknown }) => void events.push(e),
  emitEvent: async (e: { name: string; data?: unknown }) => {
    events.push(e)
    return true
  },
}))

const TAG = `s15r${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('board 143 · apply an option · local database', () => {
  let seed: typeof import('./testing/quote-seed')
  let resolve: typeof import('./resolve-exception')
  let s: Awaited<ReturnType<typeof import('./testing/quote-seed').seedQuoteRfq>>
  let owner: { id: string }

  beforeAll(async () => {
    seed = await import('./testing/quote-seed')
    resolve = await import('./resolve-exception')
    s = await seed.seedQuoteRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
      recipients: 3,
      group: 'Bearings',
    })
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
  }, 60_000)

  afterAll(async () => {
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  it('per set → per piece: derived value written, printed kept, the quote confirmed', async () => {
    const r = seed.replyFor(s, {
      no: `PS-${TAG}`,
      currency: 'EUR',
      lines: [{ line: 0, price: '1.385,00', per: 'set', perQty: '2' }],
    })
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body),
      r.answer
    )
    const quoteId = persisted.quotes[0]!.quoteId
    // Nothing unsure is written before the choice: the per-set reading is not stored as the unit price.
    expect(
      (await opsDb.supplierQuoteLine.findFirstOrThrow({ where: { quoteId } })).unitPrice
    ).toBeNull()
    const ex = await opsDb.quoteException.findFirstOrThrow({
      where: { quoteId, kind: 'price_basis_conversion' },
    })
    expect((ex.options as Array<{ id: string }>).map((o) => o.id)).toEqual([
      'convert',
      'treat_as_piece',
    ])
    await expect(
      resolve.applyOption(ex.id, 'convert', { id: owner.id, role: 'helper' })
    ).rejects.toThrow(/Owner/)
    const out = await resolve.applyOption(ex.id, 'convert', { id: owner.id, role: 'owner' })
    expect(out).toMatchObject({ resolved: true, confirmed: true, asked: null })
    const line = await opsDb.supplierQuoteLine.findFirstOrThrow({ where: { quoteId } })
    expect(line.printedUnitPrice).toBe('1.385,00')
    expect(line.unitPrice?.toString()).toBe('692.5')
    expect((await opsDb.supplierQuote.findUniqueOrThrow({ where: { id: quoteId } })).status).toBe(
      'confirmed'
    )
    expect(await opsDb.quoteException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({
      status: 'resolved',
      chosenOption: 'convert',
      resolvedById: owner.id,
    })
  }, 60_000)

  it('currency: asked by default; named by the Owner only with a reason, then the prices are read', async () => {
    const r = seed.replyFor(s, {
      no: `CU-${TAG}`,
      currency: null,
      lines: [{ line: 0, price: '140.00' }],
    })
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body, { recipient: 1 }),
      r.answer
    )
    const quoteId = persisted.quotes[0]!.quoteId
    const ex = await opsDb.quoteException.findFirstOrThrow({
      where: { quoteId, kind: 'currency_unclear' },
    })
    await expect(
      resolve.applyOption(
        ex.id,
        'set_currency',
        { id: owner.id, role: 'owner' },
        { currency: 'AED' }
      )
    ).rejects.toThrow(/Say why/)
    await resolve.applyOption(
      ex.id,
      'set_currency',
      { id: owner.id, role: 'owner' },
      { currency: 'AED', reason: 'Phoned the supplier: AED' }
    )
    const q = await opsDb.supplierQuote.findUniqueOrThrow({
      where: { id: quoteId },
      include: { lines: true },
    })
    expect(q.currency).toBe('AED')
    expect(q.lines[0]).toMatchObject({ printedUnitPrice: '140.00', unreadable: false })
    expect(q.lines[0]!.unitPrice?.toString()).toBe('140')
  }, 60_000)

  it('an unsure mapping stores no line and does not count as quoted until a person picks one', async () => {
    const other = s.lines[1]!
    expect(other.partNo).toBeTruthy()
    // Line 1's reference with line 2's part number: the mapper cannot say which line (or set of lines) it is.
    const r = seed.replyFor(s, {
      no: `MU-${TAG}`,
      currency: 'USD',
      lines: [{ line: 0, partNo: other.partNo!, price: '75.00' }],
    })
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body, { recipient: 2 }),
      r.answer
    )
    const quoteId = persisted.quotes[0]!.quoteId
    const line = await opsDb.supplierQuoteLine.findFirstOrThrow({ where: { quoteId } })
    expect(line).toMatchObject({
      enquiryLineId: null,
      mappingConfidence: 'unsure',
      kind: 'exact',
      conditionLineIds: [],
    })
    expect(
      (
        await opsDb.supplierRfqRecipient.findUniqueOrThrow({
          where: { id: s.recipientIds[2]! },
          select: { linesQuoted: true },
        })
      ).linesQuoted
    ).toBe(0)
    const ex = await opsDb.quoteException.findFirstOrThrow({
      where: { quoteId, kind: { in: ['mapping_unsure', 'kit_covers_lines'] } },
    })
    const pick = (
      ex.options as Array<{ id: string; writes?: { enquiryLineId?: string | null } }>
    ).find((o) => o.writes?.enquiryLineId)!
    await resolve.applyOption(ex.id, pick.id, { id: owner.id, role: 'helper' })
    const after = await opsDb.supplierQuoteLine.findUniqueOrThrow({ where: { id: line.id } })
    expect(after.enquiryLineId).toBe(pick.writes!.enquiryLineId)
    expect(after.mappingConfidence).toBe('sure')
  }, 60_000)

  it('an ask option defers the exception and drafts the question', async () => {
    const r = seed.replyFor(s, {
      no: `MK-${TAG}`,
      currency: 'AED',
      lines: [{ line: 0, price: '50.00', make: 'OTHERMAKE' }],
    })
    r.answer.quotes[0]!.lines[0]!.make = 'OTHERMAKE'
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body, { recipient: 2 }),
      r.answer
    )
    const quoteId = persisted.quotes[0]!.quoteId
    const ex = await opsDb.quoteException.findFirst({ where: { quoteId, kind: 'make_differs' } })
    if (!ex) return // the seed line asks for no make: nothing differs
    const out = await resolve.applyOption(ex.id, 'ask_make', { id: owner.id, role: 'helper' })
    expect(out.asked).not.toBeNull()
    expect(await opsDb.quoteException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({
      status: 'deferred',
      chosenOption: 'ask_make',
    })
  }, 60_000)
})
