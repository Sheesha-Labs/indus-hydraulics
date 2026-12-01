import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import type { StructuredResult } from '@indus/ops-ai'
import type { IdentifierFindings } from '../assistant/prompts/identifier-check.v1'
import type { SupplierQuestionsOut } from '../assistant/prompts/extract-supplier-questions.v1'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import {
  releaseSeedMailboxes,
  seedClientThread,
  seedSentRfq,
  type SentRfqSeed,
} from './testing/chasing-seed'

/**
 * S14-T06 on the local database, the full loop: a supplier asks about line 1 → #14 relays it to the client from
 * sales@ in the client's own thread, names removed (the reverse check would block a supplier's name) → once sent it
 * is a client question → the client's answer (S09 matching) answers the supplier question → #15 shares it with
 * every supplier on the line from purchase@ in each thread, the same answer block in each (the forward check would
 * block the client's name) → once sent: shared back, the asker's reply-by resumed, the line's spec notes appended,
 * the earlier price flagged for a re-quote, and the answer marked to print under the line on the quotation.
 */
const DB_URL = localDatabaseUrl()
const events: Array<{ name: string; data?: unknown }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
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

const TAG = `s14l${Date.now().toString(36)}`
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
const clearModel = async (): Promise<StructuredResult<IdentifierFindings>> => ok({ findings: [] })

describe.skipIf(!DB_URL)('supplier question relay and answer share · local database', () => {
  let sq: typeof import('./supplier-questions')
  let answers: typeof import('./answers')
  let decisions: typeof import('../assistant/decisions')
  let run: typeof import('../assistant/testing/run-action')
  let relayDef: typeof import('../assistant/actions/relay-supplier-questions').default
  let s: SentRfqSeed
  let client: { threadId: string; contactEmail: string }
  let owner: { id: string; initials: string }
  let line1 = ''
  let questionId = ''
  const decider = () => ({
    id: owner.id,
    initials: owner.initials,
    role: 'owner' as const,
    canSendSupplierMail: true,
    canSeeMargins: true,
  })

  async function settle(actionId: string) {
    const rows = await opsDb.outboundEmail.findMany({
      where: { actionId, status: 'scheduled' },
      select: { id: true },
    })
    for (const r of rows) {
      await opsDb.outboundEmail.update({
        where: { id: r.id },
        data: { status: 'sent', sentAt: new Date(), gmailMessageId: `g-${r.id}` },
      })
      await decisions.settleActionForOutbound(r.id)
    }
    return rows.length
  }

  beforeAll(async () => {
    sq = await import('./supplier-questions')
    answers = await import('./answers')
    decisions = await import('../assistant/decisions')
    run = await import('../assistant/testing/run-action')
    relayDef = (await import('../assistant/actions/relay-supplier-questions')).default
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    s = await seedSentRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2082-${String(Date.now()).slice(-6)}`,
      recipients: [
        { supplier: 3, replyByDays: 2, status: 'quoted' },
        { supplier: 4, replyByDays: 2 },
      ],
    })
    client = await seedClientThread(opsDb, s, TAG)
    line1 = (
      await opsDb.supplierRfqLine.findFirstOrThrow({
        where: { rfqId: s.rfqId },
        orderBy: { position: 'asc' },
        select: { lineId: true },
      })
    ).lineId
    // Supplier A priced line 1 before the question.
    await opsDb.supplierQuote.create({
      data: {
        enquiryId: s.enquiryId,
        supplierId: s.seed.supplierIds[3]!,
        rfqId: s.rfqId,
        recipientId: s.recipientIds[0]!,
        receivedAt: new Date(Date.now() - 86_400_000),
        lines: {
          create: {
            enquiryLineId: line1,
            unitPrice: 12.5,
            qtyOffered: 6,
            createdAt: new Date(Date.now() - 86_400_000),
          },
        },
      },
    })
    // Supplier B asks about line 1.
    const msg = await opsDb.mailMessage.create({
      data: {
        mailboxId: s.purchaseMailboxId,
        threadId: s.threadIds[1]!,
        gmailMessageId: `${TAG}-q`,
        direction: 'inbound',
        origin: 'live',
        classification: 'supplier_question',
        fromAddress: 'sales@example.test',
        fromName: 'Sample Person',
        toAddresses: ['purchase@example.test'],
        ccAddresses: [],
        subject: 'Re: RFQ',
        bodyText: 'For item 01, please confirm whether NACE MR0175 compliance is required.',
        sentAt: new Date(),
        labelsApplied: [],
      },
      select: { id: true },
    })
    const rec = await sq.recordSupplierQuestions(msg.id, {
      model: async () =>
        ok<SupplierQuestionsOut>({
          questions: [
            {
              text: 'Is NACE MR0175 compliance required?',
              quote: 'please confirm whether NACE MR0175 compliance is required',
              lineRef: { kind: 'line_no', value: '1' },
            },
          ],
        }),
    })
    questionId = rec.recorded[0]!
  })

  afterAll(async () => {
    await releaseSeedMailboxes(opsDb)
    await opsDb.outboundEmail.updateMany({
      where: { enquiryId: s.enquiryId, status: { in: ['scheduled', 'held'] } },
      data: { status: 'cancelled' },
    })
    await opsDb.assistantAction.updateMany({
      where: { enquiryId: s.enquiryId, state: { in: ['proposed', 'later'] } },
      data: { state: 'cancelled' },
    })
    await opsDb.$disconnect()
  })

  let relayId = ''
  it('#14 relays the question to the client from sales@ in their thread, names removed', async () => {
    const r = await run.runActionForTest(
      {
        actionKey: 'relay_supplier_questions',
        subjectType: 'enquiry',
        subjectId: s.enquiryId,
        enquiryId: s.enquiryId,
        trigger: 'test',
        origin: 'live',
        sourceVersion: sq.bundleVersion('relay', [questionId]),
      },
      {
        rows: [
          {
            id: questionId,
            clientWording:
              'Line 1, the limit switch: please confirm whether NACE MR0175 compliance is required.',
          },
        ],
        intro: 'To complete our quotation we need one point confirmed:',
        openReminder: '',
      }
    )
    expect(r.state).toBe('proposed')
    relayId = r.actionId
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: r.actionId },
      select: { headline: true, checks: true, preview: true, version: true },
    })
    expect(a.headline).toMatch(
      /^Ask Sample Client LLC .+ 1 question from 1 supplier in one email\.$/
    )
    const p = a.preview as {
      to: string[]
      subject: string
      text: string
      relay: { rows: unknown[]; removed: string[] }
    }
    expect(p.to).toEqual([client.contactEmail])
    expect(p.subject.startsWith('Re: RFQ SC/RIG7/')).toBe(true)
    expect(p.text).toContain(
      '1. Line 1, the limit switch: please confirm whether NACE MR0175 compliance is required.'
    )
    expect(p.relay.rows).toHaveLength(1)
    const supplier = (
      await opsDb.company.findUniqueOrThrow({ where: { id: s.seed.supplierIds[4]! } })
    ).name
    expect(p.relay.removed).toContain(supplier)
    expect(p.text).not.toContain(supplier)
    expect(
      (a.checks as Array<{ label: string; status: string }>).find(
        (c) => c.label === 'Supplier names and references removed'
      )?.status
    ).toBe('pass')

    // The reverse check blocks a supplier's name or one of our IH-RFQ refs in client-bound text.
    const input = (
      await relayDef.gather({
        request: {
          actionKey: 'relay_supplier_questions',
          subjectType: 'enquiry',
          subjectId: s.enquiryId,
          trigger: 't',
          origin: 'live',
          sourceVersion: 'x',
        },
      })
    ).input
    const bad = await relayDef.verify(
      { rows: [], subject: 'Re: x', body: `Our supplier ${supplier} asks: B7M?`, missing: [] },
      input
    )
    expect(
      bad.checks.find((c) => c.label === 'Supplier names and references removed')?.status
    ).toBe('fail')
    const ref = await relayDef.verify(
      { rows: [], subject: 'Re: x', body: 'See IH-RFQ-2611-P04.', missing: [] },
      input
    )
    expect(ref.confidence).toBe('unsure')

    const out = await decisions.approve({ actionId: r.actionId, version: a.version }, decider())
    expect(out.state).toBe('queued')
    const o = await opsDb.outboundEmail.findFirstOrThrow({
      where: { actionId: r.actionId },
      select: { kind: true, mailboxId: true, threadId: true },
    })
    expect(o).toMatchObject({
      kind: 'supplier_question_relay',
      mailboxId: s.salesMailboxId,
      threadId: client.threadId,
    })
    await settle(r.actionId)
    const q = await opsDb.supplierQuestion.findUniqueOrThrow({
      where: { id: questionId },
      select: { status: true, clientQuestionId: true, relayActionId: true },
    })
    expect(q).toMatchObject({ status: 'relayed', relayActionId: relayId })
    const cq = await opsDb.clientQuestion.findUniqueOrThrow({ where: { id: q.clientQuestionId! } })
    expect(cq).toMatchObject({ status: 'sent', lineId: line1 })
    // The asker's reply-by stays paused.
    expect(
      (await opsDb.supplierRfqRecipient.findUniqueOrThrow({ where: { id: s.recipientIds[1]! } }))
        .replyByPausedAt
    ).not.toBeNull()
  })

  it('the client’s answer answers the supplier question (S09 matching)', async () => {
    const q = await opsDb.supplierQuestion.findUniqueOrThrow({
      where: { id: questionId },
      select: { clientQuestionId: true },
    })
    const reply = await opsDb.mailMessage.create({
      data: {
        mailboxId: s.salesMailboxId,
        threadId: client.threadId,
        gmailMessageId: `${TAG}-a`,
        direction: 'inbound',
        origin: 'live',
        classification: 'client_reply',
        fromAddress: client.contactEmail,
        fromName: 'Jordan Example',
        toAddresses: ['sales@example.test'],
        ccAddresses: [],
        subject: 'Re: RFQ',
        bodyText: 'NACE MR0175 required, sour service. B7M bolting.',
        bodyTextHash: `${TAG}-ah`,
        sentAt: new Date(),
        labelsApplied: [],
      },
      select: { id: true },
    })
    events.length = 0
    const m = await run.runActionForTest(
      {
        actionKey: 'match_client_answers',
        subjectType: 'mail_message',
        subjectId: reply.id,
        enquiryId: s.enquiryId,
        trigger: 'test',
        origin: 'live',
        sourceVersion: `${TAG}-ah`,
      },
      {
        answers: [
          {
            id: q.clientQuestionId!,
            answered: true,
            answerQuote: 'NACE MR0175 required, sour service. B7M bolting.',
          },
        ],
      }
    )
    if (m.state === 'proposed') {
      const a = await opsDb.assistantAction.findUniqueOrThrow({
        where: { id: m.actionId },
        select: { version: true },
      })
      await decisions.approve({ actionId: m.actionId, version: a.version }, decider())
    }
    const sqRow = await opsDb.supplierQuestion.findUniqueOrThrow({ where: { id: questionId } })
    expect(sqRow).toMatchObject({
      status: 'answered',
      answerSource: 'client',
      answerText: 'NACE MR0175 required, sour service. B7M bolting.',
    })
    expect(events.some((e) => e.name === 'ops/rfq.answers.ready')).toBe(true)
  })

  it('#15 shares the same answer with every supplier on the line; once sent the effects follow', async () => {
    const ids = await answers.answeredQuestionIds(s.enquiryId)
    expect(ids).toEqual([questionId])
    const prep = await answers.prepareShare(s.enquiryId, ids, { model: clearModel })
    expect(prep.drafts).toBe(2)
    const rows = await opsDb.outboundEmail.findMany({
      where: {
        kind: 'client_answer_share',
        idempotencyKey: { startsWith: `share:${prep.version}:` },
      },
      select: { bodyText: true, subjectId: true, threadId: true, mailboxId: true },
    })
    const block = (t: string) =>
      t.slice(t.indexOf('Line 1 ('), t.indexOf('bolting.') + 'bolting.'.length)
    expect(block(rows[0]!.bodyText!)).toBe(block(rows[1]!.bodyText!))
    expect(rows.every((r) => r.mailboxId === s.purchaseMailboxId)).toBe(true)
    expect(rows.find((r) => r.subjectId === s.recipientIds[0])!.bodyText).toContain(
      'As you have already quoted line 1, please send your revised price for it.'
    )

    const r = await run.runActionForTest({
      actionKey: 'share_client_answers',
      subjectType: 'enquiry',
      subjectId: s.enquiryId,
      enquiryId: s.enquiryId,
      trigger: 'test',
      origin: 'live',
      sourceVersion: `share:${prep.version}`,
      mailboxId: s.purchaseMailboxId,
    })
    expect(r.state).toBe('proposed')
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: r.actionId },
      select: { version: true, headline: true },
    })
    const no = (
      await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: line1 }, select: { no: true } })
    ).no
    expect(a.headline).toBe(`Share the answer on line ${no} with 2 suppliers.`)
    await decisions.approve({ actionId: r.actionId, version: a.version }, decider())
    expect(await settle(r.actionId)).toBe(2)

    const q = await opsDb.supplierQuestion.findUniqueOrThrow({ where: { id: questionId } })
    expect(q).toMatchObject({ status: 'shared_back', requoteRequested: true })
    expect(q.answerSharedAt).not.toBeNull()
    const asker = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[1]! },
    })
    expect(asker.status).toBe('sent')
    expect(asker.replyByPausedAt).toBeNull()
    expect(asker.replyBy!.getTime()).toBeGreaterThanOrEqual(asker.replyByBeforePause!.getTime())
    expect(
      (await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: line1 } })).specNotes
    ).toContain('NACE MR0175 required')
    const stale = await opsDb.supplierQuoteLine.findFirstOrThrow({
      where: { enquiryLineId: line1 },
    })
    expect(stale.staleReason).toBe('spec_changed_awaiting_requote')
    expect(
      (await opsDb.clientQuestion.findUniqueOrThrow({ where: { id: q.clientQuestionId! } }))
        .printOnQuotation
    ).toBe(true)
  })

  it('the forward check blocks the client’s name in a shared answer', async () => {
    const c = await opsDb.company.findUniqueOrThrow({
      where: { id: s.seed.clientId },
      select: { name: true },
    })
    const q2 = await opsDb.supplierQuestion.create({
      data: {
        recipientId: s.recipientIds[1]!,
        lineId: line1,
        sourceMessageId: (
          await opsDb.mailMessage.findFirstOrThrow({ where: { gmailMessageId: `${TAG}-q` } })
        ).id,
        question: 'Delivery site?',
        status: 'answered',
        answerText: `Deliver to ${c.name} yard.`,
        answerSource: 'client',
      },
      select: { id: true },
    })
    await answers.prepareShare(s.enquiryId, [q2.id], { model: clearModel })
    const draft = await opsDb.outboundEmail.findFirstOrThrow({
      where: { kind: 'client_answer_share', status: 'draft', bodyText: { contains: 'Deliver to' } },
      select: { identifierCheck: true },
    })
    expect((draft.identifierCheck as { passed: boolean }).passed).toBe(false)
  })
})
