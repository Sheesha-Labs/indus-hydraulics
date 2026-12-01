/**
 * S14 e2e and parity data for boards 64 and 108, built down the real server path with fixture model answers (no
 * network): supplier questions recorded from their emails, a relay to the client approved and sent, the client's
 * answer matched (S09), the answer shared back and sent, an answer from Indus shared, and a question still new.
 * Run from tests/support/run-step.ts ('question-world' / 'relay-card').
 */
import { opsDb } from '@indus/ops-db'

type Ok<T> = {
  ok: true
  value: T
  usage: unknown
  costUsd: string
  stopReason: string
  model: string
  attempts: number
  callIds: string[]
}
const ok = <T>(value: T): Ok<T> => ({
  ok: true,
  value,
  usage: {},
  costUsd: '0',
  stopReason: 'end_turn',
  model: 'fixture',
  attempts: 1,
  callIds: [],
})

export interface WorldInput {
  enquiryId: string
  rfqId: string
  recipientIds: string[]
  threadIds: string[]
  purchaseMailboxId: string
  salesMailboxId: string
  clientThreadId: string
  contactEmail: string
  ownerId: string
  /** relay-card: stop with the relay waiting in Review. */
  stopAtRelay?: boolean
}

async function ask(
  w: WorldInput,
  i: number,
  tag: string,
  ask: { text: string; quote: string; body: string; pos: number }
) {
  const { recordSupplierQuestions } = await import('../../src/server/sourcing/supplier-questions')
  const m = await opsDb.mailMessage.create({
    data: {
      mailboxId: w.purchaseMailboxId,
      threadId: w.threadIds[i]!,
      gmailMessageId: `${tag}-${i}-${ask.pos}-${Date.now()}`,
      direction: 'inbound',
      origin: 'live',
      classification: 'supplier_question',
      fromAddress: 'sales@example.test',
      fromName: i === 0 ? 'Sample Person' : 'Example Person',
      toAddresses: ['purchase@example.test'],
      ccAddresses: [],
      subject: 'Re: RFQ',
      bodyText: ask.body,
      sentAt: new Date(Date.now() - (3 - i) * 86_400_000),
      labelsApplied: [],
    },
    select: { id: true },
  })
  const out = await recordSupplierQuestions(m.id, {
    model: async () =>
      ok({
        questions: [
          {
            text: ask.text,
            quote: ask.quote,
            lineRef: { kind: 'line_no' as const, value: String(ask.pos) },
          },
        ],
      }) as never,
  })
  return out.recorded[0]!
}

export async function buildQuestionWorld(w: WorldInput, tag: string) {
  await import('../../src/server/assistant/actions')
  const { runActionForTest } = await import('../../src/server/assistant/testing/run-action')
  const d = await import('../../src/server/assistant/decisions')
  const { bundleVersion, answerAsIndus } =
    await import('../../src/server/sourcing/supplier-questions')
  const { answeredQuestionIds, prepareShare } = await import('../../src/server/sourcing/answers')
  const owner = await opsDb.user.findUniqueOrThrow({ where: { id: w.ownerId } })
  const decider = {
    id: owner.id,
    initials: owner.initials,
    role: 'owner' as const,
    canSendSupplierMail: true,
    canSeeMargins: true,
  }
  const clear = async () => ok({ findings: [] }) as never
  const approve = async (actionId: string, optionValue?: string) => {
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: actionId },
      select: { version: true },
    })
    await d.approve(
      { actionId, version: a.version, ...(optionValue ? { optionValue } : {}) },
      decider
    )
  }
  const sendAll = async (actionId: string) => {
    const rows = await opsDb.outboundEmail.findMany({
      where: { actionId, status: 'scheduled' },
      select: { id: true },
    })
    for (const r of rows) {
      await opsDb.outboundEmail.update({
        where: { id: r.id },
        data: { status: 'sent', sentAt: new Date(), gmailMessageId: `g-${r.id}` },
      })
      await d.settleActionForOutbound(r.id)
    }
  }

  const q1 = await ask(w, 1, tag, {
    text: 'Is NACE MR0175 compliance required, and is bolting B7M or B7?',
    quote:
      'please confirm whether NACE MR0175 compliance is required, and whether bolting should be B7M or B7',
    body: 'For item 01, please confirm whether NACE MR0175 compliance is required, and whether bolting should be B7M or B7. This affects price.',
    pos: 1,
  })
  const q2 = await ask(w, 0, tag, {
    text: 'Is a local display required?',
    quote: 'Is a local display required?',
    body: 'Thank you for the RFQ. Is a local display required? Lead time is unaffected.',
    pos: 2,
  })
  const relay = await runActionForTest(
    {
      actionKey: 'relay_supplier_questions',
      subjectType: 'enquiry',
      subjectId: w.enquiryId,
      enquiryId: w.enquiryId,
      trigger: 'test',
      origin: 'live',
      sourceVersion: bundleVersion('relay', [q1, q2]),
    },
    {
      rows: [
        {
          id: q1,
          clientWording:
            'Line 1, the limit switch: please confirm whether NACE MR0175 compliance is required, and whether bolting should be B7M or B7.',
        },
        { id: q2, clientWording: 'Line 2: is a local display required?' },
      ],
      intro: 'To complete our quotation we need two points confirmed:',
      openReminder: '',
    }
  )
  if (w.stopAtRelay) return { relayRef: relay.ref }
  await approve(relay.actionId)
  await sendAll(relay.actionId)

  // The client answers the first question only.
  const cq = (
    await opsDb.supplierQuestion.findUniqueOrThrow({
      where: { id: q1 },
      select: { clientQuestionId: true },
    })
  ).clientQuestionId!
  const reply = await opsDb.mailMessage.create({
    data: {
      mailboxId: w.salesMailboxId,
      threadId: w.clientThreadId,
      gmailMessageId: `${tag}-answer-${Date.now()}`,
      direction: 'inbound',
      origin: 'live',
      classification: 'client_reply',
      fromAddress: w.contactEmail,
      fromName: 'Jordan Example',
      toAddresses: ['sales@example.test'],
      ccAddresses: [],
      subject: 'Re: RFQ',
      bodyText: 'NACE MR0175 required, sour service. B7M bolting.',
      bodyTextHash: `${tag}-answer`,
      sentAt: new Date(Date.now() - 86_400_000),
      labelsApplied: [],
    },
    select: { id: true },
  })
  const match = await runActionForTest(
    {
      actionKey: 'match_client_answers',
      subjectType: 'mail_message',
      subjectId: reply.id,
      enquiryId: w.enquiryId,
      trigger: 'test',
      origin: 'live',
      sourceVersion: `${tag}-answer`,
    },
    {
      answers: [
        { id: cq, answered: true, answerQuote: 'NACE MR0175 required, sour service. B7M bolting.' },
      ],
    }
  )
  if (match.state === 'proposed') await approve(match.actionId)
  const share = async () => {
    const ids = await answeredQuestionIds(w.enquiryId)
    const prep = await prepareShare(w.enquiryId, ids, { model: clear })
    const r = await runActionForTest({
      actionKey: 'share_client_answers',
      subjectType: 'enquiry',
      subjectId: w.enquiryId,
      enquiryId: w.enquiryId,
      trigger: 'test',
      origin: 'live',
      sourceVersion: `share:${prep.version}`,
      mailboxId: w.purchaseMailboxId,
    })
    if (r.state === 'proposed') await approve(r.actionId)
    await sendAll(r.actionId)
  }
  await share()

  // A question Indus answers itself, shared; and one still new.
  const q3 = await ask(w, 1, tag, {
    text: 'Is a seal cartridge in scope?',
    quote: 'is a seal cartridge in scope?',
    body: 'One more point: is a seal cartridge in scope?',
    pos: 2,
  })
  await answerAsIndus({
    questionId: q3,
    enquiryId: w.enquiryId,
    text: 'Seal cartridge only; no barrier fluid system.',
    userId: w.ownerId,
  })
  await share()
  await ask(w, 0, tag, {
    text: 'Is a barrier fluid system in scope?',
    quote: 'is the barrier fluid system in scope?',
    body: 'For line 2, is the barrier fluid system in scope?',
    pos: 2,
  })
  return { questions: 4 }
}
