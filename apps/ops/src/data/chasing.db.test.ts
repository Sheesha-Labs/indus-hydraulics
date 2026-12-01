import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { OpsUser } from '../lib/access-core'
import { localDatabaseUrl } from '../server/mail-send/testing/fixture'

/**
 * S14-T02 · board 138 data on the local database: the recipient detail (timeline with the three chasers and the
 * escalation, the last chaser as sent, the out-of-office notes, the rule from the Autopilot rules, the escalation
 * card with its options), the Chasing view's rows with the next chaser in the supplier's zone and Dubai, and the
 * batch-approve guard that refuses anything but a waiting chaser card.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))

const TAG = `s14d${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('chasing data · local database', () => {
  let db: typeof import('@indus/ops-db').opsDb
  let chasing: typeof import('./chasing')
  let chasers: typeof import('../server/sourcing/chasers')
  let seedMod: typeof import('../server/sourcing/testing/chasing-seed')
  let run: typeof import('../server/assistant/testing/run-action')
  let user: OpsUser
  let s: import('../server/sourcing/testing/chasing-seed').SentRfqSeed
  let escalated: { recipientId: string; supplierId: string }
  let escalationId = ''

  beforeAll(async () => {
    ;({ opsDb: db } = await import('@indus/ops-db'))
    chasing = await import('./chasing')
    chasers = await import('../server/sourcing/chasers')
    seedMod = await import('../server/sourcing/testing/chasing-seed')
    run = await import('../server/assistant/testing/run-action')
    const o = await db.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    user = { ...o, role: 'owner', canSeeMargins: true } as unknown as OpsUser
    s = await seedMod.seedSentRfq(db, {
      tag: TAG,
      ref: `ENQ-2094-${String(Date.now()).slice(-6)}`,
      sentDays: 12,
      recipients: [
        { supplier: 3, replyByDays: -8, timezone: 'Asia/Tokyo' },
        { supplier: 4, replyByDays: 3 },
      ],
    })
    escalated = await seedMod.seedChaseHistory(db, s, 0, { tag: TAG, sent: 3, outOfOffice: true })
    const plan = await chasers.planChasers(new Date(), { rfqId: s.rfqId })
    if (plan.escalations[0] !== escalated.recipientId) throw new Error('the seed did not escalate')
    const e = await run.runActionForTest({
      actionKey: 'chase_suppliers',
      subjectType: 'supplier_rfq_recipient',
      subjectId: escalated.recipientId,
      enquiryId: s.enquiryId,
      trigger: 'test',
      origin: 'live',
      sourceVersion: 'escalate',
      mailboxId: s.purchaseMailboxId,
    })
    escalationId = e.actionId
  })

  afterAll(async () => {
    await seedMod.releaseSeedMailboxes(db)
    await db.assistantAction.updateMany({
      where: { enquiryId: s.enquiryId, state: { in: ['proposed', 'later'] } },
      data: { state: 'cancelled' },
    })
    await db.$disconnect()
  })

  it('board 138 detail: timeline, last chaser, out of office, rule and the escalation card', async () => {
    const rfq = await db.supplierRfq.findUniqueOrThrow({ where: { id: s.rfqId }, select: { ref: true } })
    const enquiry = await db.enquiry.findUniqueOrThrow({ where: { id: s.enquiryId }, select: { ref: true } })
    const d = await chasing.getRecipientDetail(enquiry.ref, rfq.ref, escalated.supplierId, user)
    expect(d).not.toBeNull()
    expect(d!.statusWord).toBe('no reply')
    expect(d!.timeline.map((t) => t.title)).toEqual([
      'RFQ sent from purchase@',
      'Reply-by',
      'Chaser 1 sent',
      'Chaser 2 sent',
      'Chaser 3 sent · no reply',
      expect.stringMatching(/^Escalated to /),
    ])
    expect(d!.timeline.at(-1)!.sub).toBe('Card on the right · Today › Waiting on you')
    expect(d!.lastChaser).toMatchObject({ n: 3, state: 'sent' })
    expect(d!.lastChaser!.bodyText).toContain('A short follow-up on our RFQ')
    expect(d!.outOfOffice.map((o) => o.sub)).toEqual([
      'Reply-by moved from 27 Nov to 28 Nov; chasers wait',
      'Proposed as a CC on the next message',
    ])
    expect(d!.rule).toEqual({
      first: '1 working day after reply-by',
      every: 'every 2 working days',
      escalate: 'after 3 chasers',
    })
    expect(d!.card?.id).toBe(escalationId)
    expect(d!.card?.options?.map((o) => o.value)).toEqual(['call', 'drop'])
    expect(d!.card?.batchable).toBe(false)
  })

  it('the Chasing view: next chaser in the supplier’s zone with Dubai, escalated marked', async () => {
    const enquiry = await db.enquiry.findUniqueOrThrow({ where: { id: s.enquiryId }, select: { ref: true } })
    const v = await chasing.getChasing(enquiry.ref)
    expect(v!.rows).toHaveLength(2)
    const esc = v!.rows.find((r) => r.recipientId === escalated.recipientId)!
    expect(esc).toMatchObject({ chasers: '3 of 3', nextChaser: 'Escalated', escalated: true, card: null })
    const waiting = v!.rows.find((r) => r.recipientId === s.recipientIds[1])!
    expect(waiting.nextChaser).toMatch(/^(Mon|Tue|Wed|Thu|Fri) 09:00 Dubai$/)
  })

  it('batch approve takes waiting chaser cards only', async () => {
    await expect(chasers.assertChaserCards([escalationId])).rejects.toThrow(
      /Only waiting chasers can be approved together/
    )
    await expect(chasers.assertChaserCards(['00000000-0000-7000-8000-000000000000'])).rejects.toThrow(
      /approved together/
    )
  })
})
