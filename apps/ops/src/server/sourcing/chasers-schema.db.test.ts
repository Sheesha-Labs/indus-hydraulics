import { afterAll, describe, expect, it } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S14-T00 on the local database: at most three chasers per recipient and one row per (recipient, n); a skipped
 * chaser says why; a paused reply-by keeps the date it paused from; the question routing toggles are booleans.
 */
const DB_URL = localDatabaseUrl()
const TAG = `s14s${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('chaser and question schema · local database', () => {
  afterAll(async () => {
    await opsDb.$disconnect()
  })

  async function world() {
    const e = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2096-${String(Date.now()).slice(-6)}`,
        title: `Limit switches ${TAG}`,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'sourcing',
      },
      select: { id: true },
    })
    const s = await opsDb.company.create({
      data: { name: `Example Switch Co ${TAG}`, country: 'AE' },
      select: { id: true },
    })
    const rfq = await opsDb.supplierRfq.create({
      data: {
        ref: `IH-RFQ-9912-P${String(Date.now()).slice(-7)}${Math.floor(Math.random() * 90 + 10)}`,
        enquiryId: e.id,
        status: 'sent',
      },
      select: { id: true },
    })
    const r = await opsDb.supplierRfqRecipient.create({
      data: { rfqId: rfq.id, supplierId: s.id, status: 'sent' },
      select: { id: true },
    })
    return { enquiryId: e.id, rfqId: rfq.id, recipientId: r.id }
  }

  it('one chaser per recipient and n, and never a fourth', async () => {
    const w = await world()
    const row = { rfqId: w.rfqId, recipientId: w.recipientId, dueAt: new Date() }
    await opsDb.rfqChaser.create({ data: { ...row, n: 1 } })
    await expect(opsDb.rfqChaser.create({ data: { ...row, n: 1 } })).rejects.toMatchObject({
      code: 'P2002',
    })
    await opsDb.rfqChaser.create({ data: { ...row, n: 2 } })
    await opsDb.rfqChaser.create({ data: { ...row, n: 3 } })
    await expect(opsDb.rfqChaser.create({ data: { ...row, n: 4 } })).rejects.toThrow(
      /rfq_chaser_n_check|check constraint/
    )
    expect(await opsDb.rfqChaser.count({ where: { recipientId: w.recipientId } })).toBe(3)
  })

  it('a skipped chaser says why', async () => {
    const w = await world()
    await expect(
      opsDb.rfqChaser.create({
        data: {
          rfqId: w.rfqId,
          recipientId: w.recipientId,
          n: 1,
          dueAt: new Date(),
          status: 'skipped',
        },
      })
    ).rejects.toThrow(/rfq_chaser_skip_reason_check/)
    await opsDb.rfqChaser.create({
      data: {
        rfqId: w.rfqId,
        recipientId: w.recipientId,
        n: 1,
        dueAt: new Date(),
        status: 'skipped',
        skipReason: 'Replied',
      },
    })
  })

  it('a paused reply-by keeps the date it paused from', async () => {
    const w = await world()
    await expect(
      opsDb.supplierRfqRecipient.update({
        where: { id: w.recipientId },
        data: { replyByPausedAt: new Date() },
      })
    ).rejects.toThrow(/supplier_rfq_recipient_pause_check/)
    await opsDb.supplierRfqRecipient.update({
      where: { id: w.recipientId },
      data: { replyByPausedAt: new Date(), replyByBeforePause: new Date('2026-12-03') },
    })
  })

  it('question routing defaults to all three on and refuses anything but booleans', async () => {
    const w = await world()
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: w.enquiryId },
      select: { questionRouting: true },
    })
    expect(e.questionRouting).toEqual({
      answerFromEnquiry: true,
      waitForClient: true,
      shareWithAllOnLine: true,
    })
    await expect(
      opsDb.enquiry.update({
        where: { id: w.enquiryId },
        data: { questionRouting: { answerFromEnquiry: 'yes', waitForClient: true } },
      })
    ).rejects.toThrow(/enquiry_question_routing_check/)
  })

  it('an answer always says where it came from', async () => {
    const w = await world()
    const thread = await opsDb.mailThread.findFirst({ select: { id: true, mailboxId: true } })
    const msg = thread
      ? await opsDb.mailMessage.findFirst({ where: { threadId: thread.id }, select: { id: true } })
      : null
    if (!msg) return
    await expect(
      opsDb.supplierQuestion.create({
        data: {
          recipientId: w.recipientId,
          sourceMessageId: msg.id,
          question: 'Bolting B7M or B7?',
          answerText: 'B7M',
        },
      })
    ).rejects.toThrow(/supplier_question_answer_has_source_check/)
  })
})
