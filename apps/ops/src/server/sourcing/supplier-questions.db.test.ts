import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import type { StructuredResult } from '@indus/ops-ai'
import type { SupplierQuestionsOut } from '../assistant/prompts/extract-supplier-questions.v1'
import type { AnswerFromEnquiryOut } from '../assistant/prompts/answer-from-enquiry.v1'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import { releaseSeedMailboxes, seedSentRfq, type SentRfqSeed } from './testing/chasing-seed'

/**
 * S14-T05 on the local database: a supplier's question is recorded with its verbatim quote as a span and mapped to
 * the line by our internal ref, the RFQ position or the part number (none: the whole RFQ); a quote not in the email
 * is never recorded; the supplier becomes "Replied: question" with its reply-by paused (the date kept); the routing
 * answers from what the enquiry holds (verbatim only) and leaves the rest for the client; the toggles save against
 * the value seen; board 64's view lists, threads and shows the effect.
 */
const DB_URL = localDatabaseUrl()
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

const TAG = `s14q${Date.now().toString(36)}`
const ok = <T>(value: T): StructuredResult<T> =>
  ({
    ok: true,
    value,
    usage: {} as never,
    costUsd: '0',
    stopReason: 'end_turn',
    model: 'claude-sonnet-5-5',
    attempts: 1,
    callIds: [],
  }) as StructuredResult<T>

describe.skipIf(!DB_URL)('supplier questions · local database', () => {
  let sq: typeof import('./supplier-questions')
  let view: typeof import('../../data/supplier-questions')
  let s: SentRfqSeed
  let owner: { id: string }
  let lines: Array<{
    lineId: string
    position: number
    no: number
    partNo: string | null
    internalRef: string
  }>
  let messageId = ''

  beforeAll(async () => {
    sq = await import('./supplier-questions')
    view = await import('../../data/supplier-questions')
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
    s = await seedSentRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2083-${String(Date.now()).slice(-6)}`,
      recipients: [
        { supplier: 3, replyByDays: 2 },
        { supplier: 4, replyByDays: 2 },
      ],
    })
    const { rfqEmailLines } = await import('./rfq-lines')
    lines = (await rfqEmailLines(s.rfqId)).map((l) => ({
      lineId: l.lineId,
      position: l.position,
      no: l.lineNo,
      partNo: l.partNo,
      internalRef: l.internalRef,
    }))
    const body = [
      `For item ${lines[0]!.internalRef}, please confirm whether NACE MR0175 compliance is required.`,
      `On line 2, is a local display required?`,
      `For ${lines[1]!.partNo}, may we offer the IP67 version?`,
      'Where should the goods be delivered?',
    ].join('\n\n')
    messageId = (
      await opsDb.mailMessage.create({
        data: {
          mailboxId: s.purchaseMailboxId,
          threadId: s.threadIds[0]!,
          gmailMessageId: `${TAG}-q`,
          direction: 'inbound',
          origin: 'live',
          classification: 'supplier_question',
          fromAddress: 'sales@example.test',
          fromName: 'Sample Person',
          toAddresses: ['purchase@example.test'],
          ccAddresses: [],
          subject: 'Re: RFQ',
          bodyText: body,
          bodyTextHash: `${TAG}-h`,
          sentAt: new Date(),
          labelsApplied: [],
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await releaseSeedMailboxes(opsDb)
    await opsDb.$disconnect()
  })

  it('records each question with its span and line; an unresolved quote is dropped; reply-by pauses', async () => {
    const model = async () =>
      ok<SupplierQuestionsOut>({
        questions: [
          {
            text: 'Is NACE MR0175 required?',
            quote: 'please confirm whether NACE MR0175 compliance is required',
            lineRef: { kind: 'internal_ref', value: lines[0]!.internalRef },
          },
          {
            text: 'Is a local display required?',
            quote: 'is a local display required?',
            lineRef: { kind: 'line_no', value: 'line 2' },
          },
          {
            text: 'May we offer IP67?',
            quote: 'may we offer the IP67 version?',
            lineRef: { kind: 'part_no', value: lines[1]!.partNo ?? 'x' },
          },
          {
            text: 'Where to deliver?',
            quote: 'Where should the goods be delivered?',
            lineRef: null,
          },
          { text: 'Invented', quote: 'this sentence is not in the email at all', lineRef: null },
        ],
      })
    const before = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[0]! },
    })
    const out = await sq.recordSupplierQuestions(messageId, { model })
    expect(out.recorded).toHaveLength(4)
    expect(out.unresolved).toBe(1)
    const rows = await opsDb.supplierQuestion.findMany({
      where: { sourceMessageId: messageId },
      orderBy: { createdAt: 'asc' },
      select: { lineId: true, status: true, quoteSpan: true },
    })
    expect(rows.map((r) => r.lineId)).toEqual([
      lines[0]!.lineId,
      lines[1]!.lineId,
      lines[1]!.lineId,
      null,
    ])
    expect(
      rows.every((r) => r.status === 'received' && (r.quoteSpan as { spanId?: string }).spanId)
    ).toBe(true)
    const r = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[0]! },
    })
    expect(r.status).toBe('replied_question')
    expect(r.replyByPausedAt).not.toBeNull()
    expect(r.replyByBeforePause?.toISOString()).toBe(before.replyBy?.toISOString())
    // A second read of the same message records nothing more.
    expect((await sq.recordSupplierQuestions(messageId, { model })).skipped).toBe('already')
  })

  it('answers from the enquiry only with its own words; the rest wait for the client', async () => {
    await opsDb.enquiryLine.update({
      where: { id: lines[0]!.lineId },
      data: { specNotes: 'NACE MR0175 required, sour service.' },
    })
    const answerModel = async (user: string) =>
      user.includes('NACE')
        ? ok<AnswerFromEnquiryOut>({
            answerable: true,
            quote: 'NACE MR0175 required, sour service.',
          })
        : ok<AnswerFromEnquiryOut>({
            answerable: true,
            quote: 'Invented answer not in the stored text',
          })
    const out = await sq.routeSupplierQuestions(s.enquiryId, { answerModel })
    expect(out.answered).toHaveLength(1)
    expect(out.relay).toBe(true)
    const a = await opsDb.supplierQuestion.findUniqueOrThrow({ where: { id: out.answered[0]! } })
    expect(a).toMatchObject({
      answerSource: 'enquiry',
      status: 'answered',
      answerText: 'NACE MR0175 required, sour service.',
    })
  })

  it('the toggles save against the value seen', async () => {
    const cur = { answerFromEnquiry: true, waitForClient: true, shareWithAllOnLine: true }
    await sq.setQuestionRouting({
      enquiryId: s.enquiryId,
      expected: cur,
      next: { ...cur, waitForClient: false },
      userId: owner.id,
    })
    await expect(
      sq.setQuestionRouting({ enquiryId: s.enquiryId, expected: cur, next: cur, userId: owner.id })
    ).rejects.toThrow(/changed these settings/)
    const out = await sq.routeSupplierQuestions(s.enquiryId, {
      answerModel: async () => ok({ answerable: false, quote: '' }),
    })
    expect(out.relay).toBe(false)
    await sq.setQuestionRouting({
      enquiryId: s.enquiryId,
      expected: { ...cur, waitForClient: false },
      next: cur,
      userId: owner.id,
    })
  })

  it('board 64 view: rows with codes and chips, the thread, the effect and the routing', async () => {
    const enquiry = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: s.enquiryId },
      select: { ref: true },
    })
    const v = await view.getSupplierQuestions(enquiry.ref, null)
    expect(v!.rows).toHaveLength(4)
    expect(v!.open).toBe(3)
    expect(v!.rows.map((r) => r.chip.label).sort()).toEqual(['Answered', 'New', 'New', 'New'])
    expect(v!.events[0]!.title).toMatch(/ asked · Sample Person$/)
    expect(v!.events[0]!.quote).toBeTruthy()
    expect(v!.effect!.replyBys.find((r) => r.value === 'Paused · question open')).toBeTruthy()
    expect(v!.routing).toEqual({
      answerFromEnquiry: true,
      waitForClient: true,
      shareWithAllOnLine: true,
    })
  })
})
