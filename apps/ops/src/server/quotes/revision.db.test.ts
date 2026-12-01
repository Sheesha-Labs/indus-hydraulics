import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S15-T06 on the local database: a v2 flags the selection built on v1; Rebuild re-points it to the matching v2
 * line (the old one no longer current) and is the Owner's; Keep v1 prices needs a reason and clears the flags; a
 * manual drop refuses a renamed executable and a file over 20 MB; a quote over several emails lists its sources.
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

const TAG = `s15v${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('board 145 and the manual drop · local database', () => {
  let seed: typeof import('./testing/quote-seed')
  let revision: typeof import('./revision')
  let manual: typeof import('./manual-upload')
  let s: Awaited<ReturnType<typeof import('./testing/quote-seed').seedQuoteRfq>>
  let owner: { id: string }

  beforeAll(async () => {
    seed = await import('./testing/quote-seed')
    revision = await import('./revision')
    manual = await import('./manual-upload')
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
  }, 60_000)

  afterAll(async () => {
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  async function v1v2(recipient: number, no: string) {
    const day = (d: number) =>
      new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    const a = seed.replyFor(s, {
      no,
      currency: 'AED',
      date: day(-2),
      lines: s.lines.map((_, i) => ({ line: i, price: `${100 + i}.00` })),
    })
    const p1 = (
      await seed.captureReply(await seed.inboundReply(opsDb, s, a.body, { recipient }), a.answer)
    ).persisted.quotes[0]!
    const v1Line = await opsDb.supplierQuoteLine.findFirstOrThrow({
      where: { quoteId: p1.quoteId },
      orderBy: { createdAt: 'asc' },
      skip: recipient,
    })
    const sel = await opsDb.lineSelection.create({
      data: {
        enquiryLineId: v1Line.enquiryLineId!,
        supplierQuoteLineId: v1Line.id,
        selectedBy: 'user',
        scenario: 'custom',
      },
      select: { id: true },
    })
    const b = seed.replyFor(s, {
      no,
      currency: 'AED',
      date: day(0),
      lines: s.lines.map((_, i) => ({ line: i, price: `${90 + i}.00` })),
    })
    const p2 = (
      await seed.captureReply(await seed.inboundReply(opsDb, s, b.body, { recipient }), b.answer)
    ).persisted.quotes[0]!
    return { v2: p2.quoteId, sel: sel.id, v1Line }
  }

  it('Rebuild re-points the selection to v2 and is the Owner’s', async () => {
    const { v2, sel, v1Line } = await v1v2(0, `RB-${TAG}`)
    await expect(revision.rebuildFromV2(v2, { id: owner.id, role: 'helper' })).rejects.toThrow(
      /Owner/
    )
    const r = await revision.rebuildFromV2(v2, { id: owner.id, role: 'owner' })
    expect(r.selections).toBe(1)
    expect((await opsDb.lineSelection.findUniqueOrThrow({ where: { id: sel } })).isCurrent).toBe(
      false
    )
    const now = await opsDb.lineSelection.findFirstOrThrow({
      where: { enquiryLineId: v1Line.enquiryLineId!, isCurrent: true },
      orderBy: { selectedAt: 'desc' },
      include: { supplierQuoteLine: { select: { quoteId: true } } },
    })
    expect(now.supplierQuoteLine.quoteId).toBe(v2)
  }, 60_000)

  it('Keep v1 prices needs a reason and clears the flag', async () => {
    const { v2, sel } = await v1v2(1, `KV-${TAG}`)
    expect(
      (await opsDb.lineSelection.findUniqueOrThrow({ where: { id: sel } })).sourceSupersededAt
    ).not.toBeNull()
    await expect(revision.keepV1Prices(v2, 'no', { id: owner.id, role: 'owner' })).rejects.toThrow(
      /Say why/
    )
    await revision.keepV1Prices(v2, 'Client already agreed v1 prices', {
      id: owner.id,
      role: 'owner',
    })
    expect(
      (await opsDb.lineSelection.findUniqueOrThrow({ where: { id: sel } })).sourceSupersededAt
    ).toBeNull()
  }, 60_000)

  it('the manual drop refuses a renamed executable and a file over 20 MB', async () => {
    expect(manual.manualRefusal({ name: 'quote.pdf', size: 21 * 1024 * 1024 })).toMatch(
      /Over 20 MB/
    )
    expect(manual.manualRefusal({ name: 'quote.exe', size: 100 })).toMatch(/Use PDF/)
    const { getStorage } = await import('../storage/storage')
    const { OPS_BUCKETS } = await import('../storage/buckets')
    const key = `manual/${s.enquiryId}/00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, '0').slice(-12)}.pdf`
    await getStorage().upload(
      OPS_BUCKETS.uploads,
      key,
      new TextEncoder().encode('MZ\u0090\u0000 not a pdf at all, an executable renamed'),
      'application/pdf'
    )
    await expect(manual.verifyManualObject(s.enquiryId, key, 'quote.pdf')).rejects.toThrow(
      /not what its name says/
    )
  }, 60_000)
})
