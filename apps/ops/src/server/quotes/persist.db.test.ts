import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S15-T03 on the local database: a supplier reply in its RFQ thread captured with a recorded model answer.
 * A new quote keeps printed values, writes parsed values and spans, marks the recipient quoted; a copy forwarded
 * twice is one quote with two sources; a later "lead times" message is a fragment tagged with its source; a v2 on
 * the same ref supersedes v1 and flags the selection built on it; no printed currency writes no price and asks;
 * one line to follow is a partial quote with the promised date.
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

const TAG = `s15p${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('supplier quote capture · persist · local database', () => {
  let seed: typeof import('./testing/quote-seed')
  let s: Awaited<ReturnType<typeof import('./testing/quote-seed').seedQuoteRfq>>
  let release: typeof import('../sourcing/testing/chasing-seed').releaseSeedMailboxes

  beforeAll(async () => {
    seed = await import('./testing/quote-seed')
    release = (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes
    s = await seed.seedQuoteRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
      recipients: 3,
    })
  }, 60_000)

  afterAll(async () => {
    await release(opsDb)
  })

  it('the seed has at least two RFQ lines', () => {
    expect(s.lines.length).toBeGreaterThanOrEqual(2)
  })

  it('a new quote: printed kept, parsed written, spans resolved, recipient quoted', async () => {
    const r = seed.replyFor(s, {
      no: `NQ-${TAG}`,
      currency: 'AED',
      date: '14 Nov 2026',
      validity: '30 days',
      lines: s.lines.map((_, i) => ({ line: i, price: `${100 + i * 10}.00` })),
    })
    const m = await seed.inboundReply(opsDb, s, r.body)
    const { persisted } = await seed.captureReply(m, r.answer)
    expect(persisted.quotes).toHaveLength(1)
    const p = persisted.quotes[0]!
    expect(p).toMatchObject({ outcome: 'new', status: 'capturing', exceptions: 0, allSure: true })
    const q = await opsDb.supplierQuote.findUniqueOrThrow({
      where: { id: p.quoteId },
      include: { lines: { orderBy: { createdAt: 'asc' } }, sources: true },
    })
    expect(q).toMatchObject({
      currency: 'AED',
      supplierRef: `NQ-${TAG}`,
      validityDays: 30,
      captureVersion: 'capture_supplier_quote@1',
    })
    expect(q.fxRateToAed?.toString()).toBe('1')
    expect(q.validUntil?.toISOString().slice(0, 10)).toBe('2026-12-14')
    expect(q.lines[0]).toMatchObject({
      printedUnitPrice: '100.00',
      mappingMethod: 'internal_ref',
      mappingConfidence: 'sure',
      kind: 'exact',
      unreadable: false,
    })
    expect(q.lines[0]!.unitPrice?.toString()).toBe('100')
    expect(q.lines[0]!.enquiryLineId).toBe(s.lines[0]!.enquiryLineId)
    expect(q.lines[0]!.sourceSpanIds.length).toBeGreaterThanOrEqual(2)
    const span = await opsDb.sourceSpan.findUniqueOrThrow({
      where: {
        id: (q.lines[0]!.sourceHighlight as { fields: { unitPrice: string } }).fields.unitPrice,
      },
    })
    expect(span).toMatchObject({ sourceKind: 'email', resolved: 'exact', quote: '100.00' })
    expect(q.sources).toHaveLength(1)
    const rec = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[0]! },
    })
    expect(rec.status).toBe('quoted')
    expect(rec.linesQuoted).toBe(s.lines.length)

    // Forwarded twice: the same reply again in another message → one quote, two sources.
    const again = await seed.inboundReply(opsDb, s, r.body)
    const dup = await seed.captureReply(again, r.answer)
    expect(dup.persisted.quotes[0]).toMatchObject({ outcome: 'duplicate', quoteId: p.quoteId })
    expect(await opsDb.supplierQuoteSource.count({ where: { quoteId: p.quoteId } })).toBe(2)
  }, 60_000)

  it('a later lead-times message is a fragment tagged with its source', async () => {
    const r = seed.replyFor(s, {
      no: `FQ-${TAG}`,
      currency: 'AED',
      lines: s.lines.map((_, i) => ({ line: i, price: `${50 + i}.00` })),
    })
    const first = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body, { recipient: 1 }),
      r.answer
    )
    const quoteId = first.persisted.quotes[0]!.quoteId
    const f = seed.replyFor(s, {
      no: `FQ-${TAG}`,
      leadTimesOnly: true,
      lines: [{ line: 0, lead: ' 6-8 weeks' }],
    })
    f.answer.quotes[0]!.supplierQuoteNo = null
    const frag = await seed.captureReply(
      await seed.inboundReply(opsDb, s, f.body, { recipient: 1 }),
      f.answer
    )
    expect(frag.persisted.quotes[0]).toMatchObject({ outcome: 'fragment', quoteId })
    const src = await opsDb.supplierQuoteSource.findFirstOrThrow({
      where: { quoteId, contributes: 'lead_times' },
    })
    const line = await opsDb.supplierQuoteLine.findFirstOrThrow({
      where: { quoteId, enquiryLineId: s.lines[0]!.enquiryLineId },
    })
    expect(line).toMatchObject({
      leadTimeText: '6-8 weeks',
      leadTimeDays: 56,
      sourceSourceId: src.id,
    })
  }, 60_000)

  it('v2 on the same ref supersedes v1 and flags the selection built on it', async () => {
    const no = `VQ-${TAG}`
    const v1 = seed.replyFor(s, {
      no,
      currency: 'AED',
      date: '14 Nov 2026',
      lines: s.lines.map((_, i) => ({ line: i, price: `${200 + i}.00` })),
    })
    const a = await seed.captureReply(
      await seed.inboundReply(opsDb, s, v1.body, { recipient: 2 }),
      v1.answer
    )
    const v1Id = a.persisted.quotes[0]!.quoteId
    const v1Line = await opsDb.supplierQuoteLine.findFirstOrThrow({
      where: { quoteId: v1Id },
      select: { id: true, enquiryLineId: true },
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
    const v2 = seed.replyFor(s, {
      no,
      currency: 'AED',
      date: '17 Nov 2026',
      lines: s.lines.map((_, i) => ({ line: i, price: `${190 + i}.00` })),
    })
    const b = await seed.captureReply(
      await seed.inboundReply(opsDb, s, v2.body, { recipient: 2 }),
      v2.answer
    )
    const p2 = b.persisted.quotes[0]!
    expect(p2.outcome).toBe('revision')
    const q2 = await opsDb.supplierQuote.findUniqueOrThrow({ where: { id: p2.quoteId } })
    expect(q2).toMatchObject({ version: 2, supersedesId: v1Id })
    expect((await opsDb.supplierQuote.findUniqueOrThrow({ where: { id: v1Id } })).status).toBe(
      'superseded'
    )
    expect(
      (await opsDb.lineSelection.findUniqueOrThrow({ where: { id: sel.id } })).sourceSupersededAt
    ).not.toBeNull()
  }, 60_000)

  it('no printed currency: no price written, unreadable, a currency_unclear exception', async () => {
    const t = await seed.seedQuoteRfq(opsDb, {
      tag: `${TAG}c`,
      ref: `ENQ-2026-${String((Date.now() + 7) % 9000).padStart(4, '0')}`,
    })
    const r = seed.replyFor(t, {
      no: `CQ-${TAG}`,
      currency: null,
      lines: [
        { line: 0, price: '140.00' },
        { line: 1, state: 'to_follow', promised: '30 Nov 2026' },
      ],
    })
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, t, r.body),
      r.answer
    )
    const p = persisted.quotes[0]!
    expect(p.status).toBe('needs_review')
    const q = await opsDb.supplierQuote.findUniqueOrThrow({
      where: { id: p.quoteId },
      include: { lines: { orderBy: { createdAt: 'asc' } }, exceptions: true },
    })
    expect(q.currency).toBeNull()
    expect(q.lines[0]).toMatchObject({
      printedUnitPrice: '140.00',
      unitPrice: null,
      unreadable: true,
    })
    expect(q.lines[1]).toMatchObject({ kind: 'to_follow' })
    expect(q.lines[1]!.promisedBy?.toISOString().slice(0, 10)).toBe('2026-11-30')
    expect(q.exceptions.map((e) => e.kind)).toContain('currency_unclear')
    const rec = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: t.recipientIds[0]! },
    })
    expect(rec.status).toBe('partial_quote')
    expect(rec.promisedBy?.toISOString().slice(0, 10)).toBe('2026-11-30')
  }, 60_000)
})
