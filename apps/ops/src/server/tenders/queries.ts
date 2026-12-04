import 'server-only'
import { effectNote, type LineChange } from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import type { AuditEntry } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor } from '../assistant/write-tracked'
import { applyLineEditsTx, emitLinesChanged } from '../enquiry/lines'
import { allocate, type NumberTx } from '../numbering/allocate'

/**
 * Technical queries (S32-T03, board 174). A TQ is numbered TQ-nn from the per-tender `tender_query` series inside
 * the transaction that creates it (never max() + 1). Supplier questions on a tender's RFQs become TQs instead of
 * client relays; the Assistant drafts the buyer's text (tender_query_draft, Draft and ask) with no supplier
 * identity; a person copies it to the portal and marks it posted (or, on an email tender, approving sends it
 * from sales@ through the queue). An answer changes the line through the S14 line path, so every supplier on it
 * gets the same text in its own thread (rfq_change_followup, Draft and ask).
 */
type Tx = Prisma.TransactionClient
type Actor = { id: string; role: 'owner' | 'helper' }

export interface NewTq {
  lineId?: string | null
  origin: $Enums.TenderQueryOrigin
  question: string
  fromSupplierId?: string | null
}

export async function createTq(
  tx: Tx,
  tenderId: string,
  q: NewTq,
  actor: { kind: 'user'; id: string } | { kind: 'assistant' }
): Promise<{ id: string; ref: string; enquiryId: string }> {
  const t = await tx.tender.findUnique({
    where: { id: tenderId },
    select: { id: true, enquiryId: true, submissionMethod: true },
  })
  if (!t) throw new SafeError('That tender is not here.')
  const question = q.question.trim()
  if (question.length < 5) throw new SafeError('Write the question.')
  if (q.lineId) {
    const line = await tx.enquiryLine.findFirst({
      where: { id: q.lineId, enquiryId: t.enquiryId },
      select: { id: true },
    })
    if (!line) throw new SafeError('That line is not on this tender.')
  }
  const n = await allocate(tx as NumberTx, 'tender_query', tenderId, {
    type: 'tender',
    id: tenderId,
  })
  const row = await tx.tenderQuery.create({
    data: {
      tenderId,
      ref: n.formatted,
      lineId: q.lineId ?? null,
      origin: q.origin,
      fromSupplierId: q.origin === 'supplier' ? (q.fromSupplierId ?? null) : null,
      question,
      status: 'draft',
      channel:
        t.submissionMethod === 'email'
          ? 'email'
          : t.submissionMethod === 'hand_delivery'
            ? 'hand'
            : 'portal',
    },
    select: { id: true, ref: true },
  })
  await tx.activityEvent.create({
    data: {
      actorKind: actor.kind,
      actorId: actor.kind === 'user' ? actor.id : null,
      subjectType: 'enquiry',
      subjectId: t.enquiryId,
      enquiryId: t.enquiryId,
      kind: 'other',
      field: 'tender.query',
      after: { ref: row.ref, origin: q.origin },
      note: `${row.ref} raised${q.origin === 'supplier' ? ' from a supplier question' : ''}`,
    },
  })
  return { ...row, enquiryId: t.enquiryId }
}

/** Ask the Assistant for the buyer's text (after the commit). */
export async function requestTqDraft(enquiryId: string, tqId: string, version = 0) {
  await requestAction({
    actionKey: 'tender_query_draft',
    subjectType: 'tender',
    subjectId: tqId,
    enquiryId,
    trigger: 'tender.query.raised',
    origin: 'live',
    sourceVersion: `tq:${tqId}:${version}`,
  })
}

/**
 * S14 branch: supplier questions recorded on a tender's RFQ become TQs (origin supplier), never a client relay.
 * The questions are marked bundled (they live on in the TQ log). Returns the TQs to draft.
 */
export async function routeTenderQuestions(
  enquiryId: string,
  supplierQuestionIds: readonly string[]
): Promise<Array<{ id: string; ref: string }>> {
  if (!supplierQuestionIds.length) return []
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'assistant' })
    const t = await tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    if (!t) return []
    const qs = await tx.supplierQuestion.findMany({
      where: { id: { in: [...supplierQuestionIds] }, status: 'received' },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        question: true,
        lineId: true,
        recipient: { select: { supplierId: true } },
      },
    })
    const out: Array<{ id: string; ref: string }> = []
    for (const q of qs) {
      const tq = await createTq(
        tx,
        t.id,
        {
          origin: 'supplier',
          question: q.question,
          lineId: q.lineId,
          fromSupplierId: q.recipient.supplierId,
        },
        { kind: 'assistant' }
      )
      await tx.supplierQuestion.update({ where: { id: q.id }, data: { status: 'bundled' } })
      out.push({ id: tq.id, ref: tq.ref })
    }
    return out
  }, TX_OPTIONS)
}

async function tqOf(tx: Tx, id: string, version?: number) {
  const q = await tx.tenderQuery.findUnique({
    where: { id },
    select: {
      id: true,
      ref: true,
      status: true,
      version: true,
      channel: true,
      lineId: true,
      buyerFormatText: true,
      tender: { select: { id: true, enquiryId: true } },
    },
  })
  if (!q) throw new SafeError('That TQ is not here.')
  if (version !== undefined && q.version !== version)
    throw new SafeError('Someone changed this TQ since you opened it. Reload and try again.')
  return q
}

const auditOf = (
  enquiryId: string,
  ref: string,
  field: string,
  after: Prisma.InputJsonValue,
  note: string
): AuditEntry => ({
  subjectType: 'enquiry',
  subjectId: enquiryId,
  enquiryId,
  kind: 'other',
  field,
  after,
  note: `${ref}: ${note}`,
})

/** Portal or hand: a person posted the text. An email tender posts by sending (approve on the card). */
export async function markTqPosted(
  tx: Tx,
  id: string,
  i: { postedAt: Date; version: number },
  actor: Actor
): Promise<AuditEntry[]> {
  const q = await tqOf(tx, id, i.version)
  if (q.channel === 'email')
    throw new SafeError('An email TQ is posted by sending it from its card.')
  if (q.status !== 'draft') throw new SafeError(`${q.ref} is ${q.status} already.`)
  if (!q.buyerFormatText) throw new SafeError('Approve the buyer’s text first.')
  await tx.tenderQuery.update({
    where: { id },
    data: {
      status: 'posted',
      postedAt: i.postedAt,
      postedById: actor.id,
      version: { increment: 1 },
    },
  })
  return [
    auditOf(q.tender.enquiryId, q.ref, 'tender.query.status', 'posted', 'posted on the portal'),
  ]
}

/** "Copy text" happens in the browser; this records who copied and when. */
export async function logTqCopied(tx: Tx, id: string): Promise<void> {
  await tqOf(tx, id)
  await tx.tenderQuery.update({ where: { id }, data: { copiedAt: new Date() } })
}

/** A person's own buyer text (an "ours" TQ, or an edit of the draft before posting). */
export async function setTqBuyerText(
  tx: Tx,
  id: string,
  text: string,
  version: number
): Promise<AuditEntry[]> {
  const q = await tqOf(tx, id, version)
  if (q.status !== 'draft') throw new SafeError(`${q.ref} was posted; its text stays as posted.`)
  const t = text.trim()
  if (t.length < 5) throw new SafeError('Write the text the buyer will read.')
  await tx.tenderQuery.update({
    where: { id },
    data: {
      buyerFormatText: t,
      identifierCheck: { manual: true, at: new Date().toISOString() },
      version: { increment: 1 },
    },
  })
  return [
    auditOf(q.tender.enquiryId, q.ref, 'tender.query.text', t.slice(0, 200), 'buyer text written'),
  ]
}

export interface TqAnswerEffect {
  /** The line's spec as the buyer answered it. */
  lineSpec?: string | null
  equivalentsAllowed?: boolean
  /** A quantity change is an addendum (T06), never edited here. */
  quantity?: string | null
}

/**
 * The buyer's answer: status answered; a spec change goes through the S14 line path (tracked, then
 * `ops/enquiry.lines.changed`, so ops.rfq.change drafts one update per affected supplier and asks
 * rfq_change_followup); equivalents allowed sets the line's policy and is relayed the same way; a quantity change
 * is recorded as an addendum for the addendum flow.
 */
export async function recordTqAnswer(
  id: string,
  i: { answer: string; answeredAt: Date; effect: TqAnswerEffect; version: number },
  actor: Actor
): Promise<{ audit: AuditEntry[]; relayed: number }> {
  let changes: LineChange[] = []
  let enquiryId = ''
  const audit = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const q = await tqOf(tx, id, i.version)
    enquiryId = q.tender.enquiryId
    if (q.status === 'answered') throw new SafeError(`${q.ref} is answered already.`)
    const answer = i.answer.trim()
    if (answer.length < 2) throw new SafeError('Write the buyer’s answer.')
    const spec =
      i.effect.lineSpec?.trim() ||
      (i.effect.equivalentsAllowed ? `Equivalents accepted (${q.ref}): ${answer}` : '')
    if ((spec || i.effect.equivalentsAllowed || i.effect.quantity) && !q.lineId)
      throw new SafeError('This TQ is not on a line; record the answer with no change.')
    if (q.lineId && i.effect.equivalentsAllowed)
      await tx.enquiryLine.update({
        where: { id: q.lineId },
        data: {
          equivalentsPolicy: 'equivalents_allowed',
          equivalentsDecidedById: actor.id,
          equivalentsDecidedAt: new Date(),
        },
      })
    if (q.lineId && spec)
      changes = await applyLineEditsTx(tx, {
        enquiryId,
        edits: [{ kind: 'spec_update', lineId: q.lineId, specNotes: spec }],
        actor: { kind: 'user', id: actor.id },
        cause: { type: 'enquiry', id: enquiryId },
      })
    let addendumId: string | null = null
    if (q.lineId && i.effect.quantity) {
      const last = await tx.tenderAddendum.findFirst({
        where: { tenderId: q.tender.id },
        orderBy: { no: 'desc' },
        select: { no: true },
      })
      addendumId = (
        await tx.tenderAddendum.create({
          data: {
            tenderId: q.tender.id,
            no: (last?.no ?? 0) + 1,
            receivedAt: i.answeredAt,
            summary: `${q.ref} answer: quantity ${i.effect.quantity}`,
            changes: [
              { kind: 'quantity', lineId: q.lineId, qty: i.effect.quantity },
            ] as unknown as Prisma.InputJsonValue,
          },
          select: { id: true },
        })
      ).id
    }
    const relayTo = q.lineId && spec ? await suppliersOnLine(tx, q.lineId) : 0
    const note = effectNote({
      specChanged: !!spec && !i.effect.equivalentsAllowed,
      relayedTo: relayTo,
      equivalentsAllowed: !!i.effect.equivalentsAllowed,
      quantityChange: !!i.effect.quantity,
    })
    await tx.tenderQuery.update({
      where: { id },
      data: {
        status: 'answered',
        answer,
        answeredAt: i.answeredAt,
        effectNote: note,
        addendumId,
        ...(relayTo ? { relayedAt: new Date() } : {}),
        version: { increment: 1 },
      },
    })
    return [
      auditOf(
        enquiryId,
        q.ref,
        'tender.query.answer',
        answer.slice(0, 200),
        note ?? 'answered, no change'
      ),
    ]
  }, TX_OPTIONS)
  if (changes.length)
    await emitLinesChanged({ enquiryId, cause: { type: 'enquiry', id: enquiryId } }, changes)
  return { audit, relayed: changes.length }
}

async function suppliersOnLine(tx: Tx, lineId: string): Promise<number> {
  const rows = await tx.supplierRfqRecipient.findMany({
    where: {
      removedAt: null,
      status: { notIn: ['draft', 'awaiting_approval', 'scheduled', 'withdrawn', 'bounced'] },
      rfq: { status: 'sent', lines: { some: { lineId, droppedAt: null } } },
    },
    select: { supplierId: true },
  })
  return new Set(rows.map((r) => r.supplierId)).size
}
