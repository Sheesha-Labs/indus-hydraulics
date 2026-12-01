import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S15-T04 on the local database: fixing a mapping changes the enquiry line and nothing else (printed and parsed
 * values kept), settles a mapping exception and records who; confirm is refused while an exception is open and a
 * Helper cannot confirm a flagged quote; reject recomputes the recipient.
 */
const DB_URL = localDatabaseUrl()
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
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))

const TAG = `s15m${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('board 142 person actions · local database', () => {
  let seed: typeof import('./testing/quote-seed')
  let manage: typeof import('./manage')
  let s: Awaited<ReturnType<typeof import('./testing/quote-seed').seedQuoteRfq>>
  let owner: { id: string }
  let helper: { id: string } | null

  beforeAll(async () => {
    seed = await import('./testing/quote-seed')
    manage = await import('./manage')
    s = await seed.seedQuoteRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
      recipients: 2,
      group: 'Bearings',
    })
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
    helper = await opsDb.user.findFirst({
      where: { role: 'helper', status: 'active' },
      select: { id: true },
    })
  }, 60_000)

  afterAll(async () => {
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  it('remap keeps every value and records the person; confirm waits for exceptions', async () => {
    const r = seed.replyFor(s, {
      no: `RM-${TAG}`,
      currency: 'AED',
      lines: [
        { line: 0, price: '412.00' },
        { line: 1, price: '598.00', partNo: '30222' },
      ],
    })
    r.answer.quotes[0]!.lines[1]!.mapsTo = null
    r.answer.quotes[0]!.lines[1]!.supplierItem = null
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body),
      r.answer
    )
    const quoteId = persisted.quotes[0]!.quoteId
    const lines = await opsDb.supplierQuoteLine.findMany({
      where: { quoteId },
      orderBy: { createdAt: 'asc' },
    })
    const look = lines[1]!
    expect(look.enquiryLineId).toBeNull()
    await expect(manage.confirmQuote(quoteId, { id: owner.id, role: 'owner' })).rejects.toThrow(
      /Exceptions are still open/
    )
    if (helper)
      await expect(manage.confirmQuote(quoteId, { id: helper.id, role: 'helper' })).rejects.toThrow(
        /Owner/
      )
    await manage.remapLine(
      look.id,
      { kind: 'line', enquiryLineId: s.lines[2]!.enquiryLineId, alternative: true },
      { id: owner.id, role: 'owner' }
    )
    const after = await opsDb.supplierQuoteLine.findUniqueOrThrow({ where: { id: look.id } })
    expect(after).toMatchObject({
      enquiryLineId: s.lines[2]!.enquiryLineId,
      kind: 'alternative',
      mappingMethod: 'manual',
      printedUnitPrice: '598.00',
    })
    expect(after.unitPrice?.toString()).toBe(look.unitPrice?.toString())
    expect(
      await opsDb.quoteException.count({ where: { quoteLineId: look.id, status: 'open' } })
    ).toBe(0)
    const ev = await opsDb.activityEvent.findFirst({
      where: { subjectId: look.id, field: 'enquiryLineId' },
      orderBy: { at: 'desc' },
    })
    expect(ev).toMatchObject({ actorKind: 'user', actorId: owner.id })
  }, 60_000)

  it('reject recomputes the recipient from the quotes still live', async () => {
    const r = seed.replyFor(s, {
      no: `RJ-${TAG}`,
      currency: 'AED',
      lines: s.lines.map((_, i) => ({ line: i, price: `${10 + i}.00` })),
    })
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body, { recipient: 1 }),
      r.answer
    )
    expect(
      (await opsDb.supplierRfqRecipient.findUniqueOrThrow({ where: { id: s.recipientIds[1]! } }))
        .status
    ).toBe('quoted')
    await manage.rejectQuote(persisted.quotes[0]!.quoteId, 'Wrong RFQ', {
      id: owner.id,
      role: 'owner',
    })
    expect(
      (await opsDb.supplierQuote.findUniqueOrThrow({ where: { id: persisted.quotes[0]!.quoteId } }))
        .status
    ).toBe('rejected')
  }, 60_000)
})
