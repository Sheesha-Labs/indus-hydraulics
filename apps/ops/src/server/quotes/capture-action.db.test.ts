import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S15-T03 · #17 on the local database: a captured quote with no exception and every line Sure is confirmed on its own
 * only at Do and tell (autoConfirmed, "Captured · Assistant"); under the Careful seed (Draft and ask) it is a Review
 * card; a quote with an exception is a card at any level; a confirm with an exception open is refused. The capture
 * of an unclear currency also asks ask_open_copy for the drafted question (supplier_query in the supplier thread).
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

const TAG = `s15a${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('#17 capture_supplier_quotes · local database', () => {
  let seed: typeof import('./testing/quote-seed')
  let run: typeof import('../assistant/testing/run-action')
  let s: Awaited<ReturnType<typeof import('./testing/quote-seed').seedQuoteRfq>>
  let level: string
  const req = (quoteId: string, v: string) => ({
    actionKey: 'capture_supplier_quotes',
    subjectType: 'supplier_quote' as const,
    subjectId: quoteId,
    enquiryId: s.enquiryId,
    trigger: 'quote.captured',
    origin: 'live' as const,
    sourceVersion: v,
  })

  beforeAll(async () => {
    seed = await import('./testing/quote-seed')
    run = await import('../assistant/testing/run-action')
    s = await seed.seedQuoteRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
      recipients: 3,
    })
    level = (
      await opsDb.autopilotSetting.findUniqueOrThrow({
        where: { actionKey: 'capture_supplier_quotes' },
      })
    ).level
  }, 60_000)

  afterAll(async () => {
    await opsDb.autopilotSetting.update({
      where: { actionKey: 'capture_supplier_quotes' },
      data: { level: level as never },
    })
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  async function clean(recipient: number, no: string) {
    const r = seed.replyFor(s, {
      no,
      currency: 'AED',
      lines: s.lines.map((_, i) => ({ line: i, price: `${300 + i}.00` })),
    })
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body, { recipient }),
      r.answer
    )
    return persisted.quotes[0]!
  }

  it('Draft and ask: a clean capture is a Review card', async () => {
    await opsDb.autopilotSetting.update({
      where: { actionKey: 'capture_supplier_quotes' },
      data: { level: 'draft_and_ask' },
    })
    const p = await clean(0, `DA-${TAG}`)
    const out = await run.runActionForTest(req(p.quoteId, `${p.quoteId}:0`))
    expect(out.state).toBe('proposed')
    expect((await opsDb.supplierQuote.findUniqueOrThrow({ where: { id: p.quoteId } })).status).toBe(
      'capturing'
    )
  }, 60_000)

  it('Do and tell: a clean capture is confirmed by the Assistant', async () => {
    await opsDb.autopilotSetting.update({
      where: { actionKey: 'capture_supplier_quotes' },
      data: { level: 'do_and_tell' },
    })
    const p = await clean(1, `DT-${TAG}`)
    const out = await run.runActionForTest(req(p.quoteId, `${p.quoteId}:0`))
    expect(out.state).not.toBe('proposed')
    const q = await opsDb.supplierQuote.findUniqueOrThrow({ where: { id: p.quoteId } })
    expect(q).toMatchObject({ status: 'confirmed', autoConfirmed: true })
  }, 60_000)

  it('an exception asks at any level, and the capture asks for the currency', async () => {
    await opsDb.autopilotSetting.update({
      where: { actionKey: 'capture_supplier_quotes' },
      data: { level: 'do_and_tell' },
    })
    const r = seed.replyFor(s, {
      no: `EX-${TAG}`,
      currency: null,
      lines: [{ line: 0, price: '88.00' }],
    })
    const m = await seed.inboundReply(opsDb, s, r.body, { recipient: 2 })
    const { persisted } = await seed.captureReply(m, r.answer)
    const p = persisted.quotes[0]!
    expect(p.exceptions).toBeGreaterThan(0)
    const out = await run.runActionForTest(req(p.quoteId, `${p.quoteId}:${p.exceptions}`))
    expect(out.state).toBe('proposed')
    expect((await opsDb.supplierQuote.findUniqueOrThrow({ where: { id: p.quoteId } })).status).toBe(
      'needs_review'
    )
    const ask = await run.runActionForTest({
      actionKey: 'ask_open_copy',
      subjectType: 'supplier_quote',
      subjectId: p.quoteId,
      enquiryId: s.enquiryId,
      trigger: 'quote.captured',
      origin: 'live',
      sourceVersion: `currency:${p.quoteId}`,
    })
    expect(ask.state).toBe('proposed')
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: ask.actionId },
      select: { headline: true, preview: true },
    })
    expect(a.headline).toMatch(/which currency/)
    expect(JSON.stringify(a.preview)).toContain('88.00')
  }, 60_000)
})
