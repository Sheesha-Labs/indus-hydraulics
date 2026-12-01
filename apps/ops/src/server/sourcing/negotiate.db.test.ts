import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S16-T06 on the local database, on a quote captured from the supplier's reply: the ask is drafted in that thread
 * (one "RE:", In-Reply-To and References set) from the purchase mailbox, lists the supplier's own items and prices
 * and our RFQ ref, never the client's name or ref; a client term planted in the wording blocks it outright.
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

const TAG = `s16n${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('negotiate supplier price · local database', () => {
  let quoteId: string
  let ref: string
  let client: { name: string; clientRef: string | null }
  let def: (typeof import('../assistant/actions/negotiate-supplier-price'))['default']

  beforeAll(async () => {
    await import('../assistant/actions')
    def = (await import('../assistant/actions/negotiate-supplier-price')).default
    const seed = await import('../quotes/testing/quote-seed')
    ref = `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`
    const s = await seed.seedQuoteRfq(opsDb, { tag: TAG, ref, recipients: 1, group: 'Bearings' })
    const r = seed.replyFor(s, {
      no: `NG-${TAG}`,
      currency: 'AED',
      lines: [
        { line: 0, price: '412.00' },
        { line: 1, price: '598.00' },
      ],
    })
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body),
      r.answer
    )
    quoteId = persisted.quotes[0]!.quoteId
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
    await (await import('../quotes/manage')).confirmQuote(quoteId, { id: owner.id, role: 'owner' })
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { ref },
      select: { clientRef: true, client: { select: { name: true } } },
    })
    client = { name: e.client!.name, clientRef: e.clientRef }
  }, 90_000)

  afterAll(async () => {
    await (await import('./testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  const request = (hint: string | null = null) => ({
    actionKey: 'negotiate_supplier_price',
    subjectType: 'supplier_quote' as const,
    subjectId: quoteId,
    trigger: 'person',
    origin: 'live' as const,
    sourceVersion: `ask:@${Date.now()}`,
    hint,
  })

  it('drafts in the supplier’s thread with only our ref, its items and prices; the check passes', async () => {
    const { input } = await def.gather({
      request: request('We need to be nearer AED 400 per unit'),
    })
    const p = await def.propose(input, null as never)
    if (!p.ok) throw new Error('expected ok')
    const v = await def.verify(p.out, input)
    expect(v.confidence).toBe('sure')
    expect(p.out.text).toContain(input.rfqRef)
    expect(p.out.text).toMatch(/AED 412\.00/)
    expect(p.out.text).toContain('We need to be nearer AED 400 per unit.')
    expect(p.out.text).not.toContain(client.name)
    if (client.clientRef) expect(p.out.text).not.toContain(client.clientRef)
    const o = def.outbound!(v, input)!
    expect(o.kind).toBe('supplier_query')
    expect(o.subject.match(/^RE:/gi)).toHaveLength(1)
    expect(o.threadId).toBe(input.threadId)
    expect(o.inReplyToRfcId).toBeTruthy()
    expect(o.referencesRfcIds?.length).toBeGreaterThan(0)
  })

  it('a client term planted in the wording is a hard block: unsure, nothing to send', async () => {
    const tpl = await opsDb.emailTemplate.findUniqueOrThrow({
      where: { key: 'supplier_price_ask' },
    })
    await opsDb.emailTemplate.update({
      where: { key: 'supplier_price_ask' },
      data: { bodyTemplate: `${tpl.bodyTemplate}\n\nFor ${client.name}.` },
    })
    try {
      const { input } = await def.gather({ request: request() })
      const p = await def.propose(input, null as never)
      if (!p.ok) throw new Error('expected ok')
      expect(p.out.check.passed).toBe(false)
      const v = await def.verify(p.out, input)
      expect(v.confidence).toBe('unsure')
      expect(def.outbound!(v, input)).toBeNull()
    } finally {
      await opsDb.emailTemplate.update({
        where: { key: 'supplier_price_ask' },
        data: { bodyTemplate: tpl.bodyTemplate },
      })
    }
  })

  it('draftPriceAsk queues the card for a confirmed quote; a hand-entered or foreign quote is refused', async () => {
    const { draftPriceAsk } = await import('./negotiate')
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
    expect(await draftPriceAsk({ ref, quoteId, lineIds: [] }, owner)).toEqual({ queued: true })
    await expect(
      draftPriceAsk({ ref: 'ENQ-2000-0001', quoteId, lineIds: [] }, owner)
    ).rejects.toThrow('not on this enquiry')
  })
})
