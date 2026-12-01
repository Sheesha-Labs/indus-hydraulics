import 'server-only'
import { proposedMessageId, replyReferences } from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { emitEventOrThrow } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor } from '../assistant/write-tracked'
import type { EffectEvent } from '../assistant/types'
import {
  contentHash,
  runFor,
  runIdentifierCheck,
  storedCheck,
  type ModelCall,
} from '../identity/check'
import { resolveSendEnvelope } from '../mail-send/envelope'
import { undoSend } from '../mail-send/undo'
import { getSetting } from '../settings/get'

/**
 * Messages in a supplier's existing RFQ thread (S14: chasers, RFQ updates, polite withdrawals, the client's answer
 * shared back). ADR-07: from purchase@ (the sending rule of the kind), Cc sales@, in the recipient's thread with
 * In-Reply-To the last message and References trimmed to 20; never a new thread when one exists, never another
 * mailbox, never resent automatically. ADR-13: the identifier check runs on the exact draft and stores a run for
 * its hash; the send gate needs that run (RUN_REQUIRED_KINDS).
 *
 *   writeFollowUpDrafts   one draft per recipient (an existing draft for the same key is replaced)
 *   followUpRows          the drafts with their check result, for a card's preview and a re-check before approval
 *   scheduleFollowUps     a person's approval: re-check every hash, then scheduled with one undo window
 *   scheduleFollowUpsTx   the same inside an Assistant effect (Do and tell), events returned for after the commit
 *   unscheduleFollowUps   undo inside the window: rows cancelled, copied back as drafts
 */
export type FollowUpKind = Extract<
  $Enums.OutboundKind,
  'supplier_chaser' | 'supplier_rfq_change' | 'supplier_rfq_withdrawal' | 'client_answer_share'
>

export interface FollowUpItem {
  recipientId: string
  subject: string
  bodyText: string
  bodyHtml: string
  /** Extra Cc beyond the rule's (an out-of-office stand-in the person approved). */
  cc?: string[]
  /** YYYY-MM-DD the message waits for (a supplier on leave): the send slot never falls before it. */
  notBefore?: Date | null
}

export interface FollowUpDraftResult {
  recipientId: string
  outboundId: string | null
  passed: boolean
  reason: string | null
}

const recipientSelect = {
  id: true,
  supplierId: true,
  contactId: true,
  threadId: true,
  outboundId: true,
  contact: { select: { email: true } },
  rfq: { select: { id: true, enquiryId: true } },
} satisfies Prisma.SupplierRfqRecipientSelect

/** The thread headers of a reply to the last message in the recipient's thread (or the RFQ as sent). */
export async function threadHeaders(r: {
  threadId: string | null
  outboundId: string | null
}): Promise<{
  threadId: string | null
  inReplyTo: string | null
  references: string[]
  subject: string | null
}> {
  const [last, rfqEmail] = await Promise.all([
    r.threadId
      ? opsDb.mailMessage.findFirst({
          where: { threadId: r.threadId },
          orderBy: { sentAt: 'desc' },
          select: { rfcMessageId: true, referencesRfcIds: true, subject: true },
        })
      : null,
    r.outboundId
      ? opsDb.outboundEmail.findUnique({
          where: { id: r.outboundId },
          select: {
            rfcMessageId: true,
            proposedRfcMessageId: true,
            referencesRfcIds: true,
            subject: true,
            threadId: true,
          },
        })
      : null,
  ])
  const threadId = r.threadId ?? rfqEmail?.threadId ?? null
  if (last?.rfcMessageId)
    return {
      threadId,
      inReplyTo: last.rfcMessageId,
      references: replyReferences(last.referencesRfcIds, last.rfcMessageId),
      subject: rfqEmail?.subject ?? last.subject,
    }
  const id = rfqEmail?.rfcMessageId ?? rfqEmail?.proposedRfcMessageId ?? null
  return {
    threadId,
    inReplyTo: id,
    references: replyReferences(rfqEmail?.referencesRfcIds ?? [], id),
    subject: rfqEmail?.subject ?? null,
  }
}

export async function writeFollowUpDrafts(input: {
  kind: FollowUpKind
  /** Idempotency prefix: "chaser:<rfqId>:<n>", "rfqchange:<changeId>" … one draft per (prefix, recipient). */
  key: string
  items: readonly FollowUpItem[]
  actor: { kind: 'assistant' } | { kind: 'user'; id: string }
  now?: Date
  model?: ModelCall
}): Promise<FollowUpDraftResult[]> {
  const now = input.now ?? new Date()
  const out: FollowUpDraftResult[] = []
  for (const item of input.items) {
    const r = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: item.recipientId },
      select: recipientSelect,
    })
    const to = r.contact?.email?.trim().toLowerCase()
    if (!to) {
      out.push({ recipientId: r.id, outboundId: null, passed: false, reason: 'No contact address' })
      continue
    }
    const headers = await threadHeaders(r)
    const envelope = await resolveSendEnvelope(input.kind, { threadId: headers.threadId })
    if (!envelope.ok) throw new SafeError(envelope.message)
    const env = envelope.envelope
    const cc = [
      ...new Set([...env.cc, ...(item.cc ?? []).map((c) => c.trim().toLowerCase())]),
    ].filter((c) => c !== to)
    const check = await runIdentifierCheck(
      {
        direction: 'to_supplier',
        enquiryId: r.rfq.enquiryId,
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.id,
        content: {
          subject: item.subject,
          bodyText: item.bodyText,
          bodyHtml: item.bodyHtml,
          to: [to],
          cc,
          attachments: [],
        },
        exemptCompanyId: r.supplierId,
      },
      input.model ? { model: input.model } : {}
    )
    const idempotencyKey = `${input.key}:${r.id}`
    const content = {
      subject: item.subject,
      bodyText: item.bodyText,
      bodyHtml: item.bodyHtml,
      toAddresses: [to],
      ccAddresses: cc,
      bccAddresses: [],
      identifierCheck: storedCheck(check, now) as Prisma.InputJsonValue,
      threadId: env.threadId,
      inReplyToRfcId: headers.inReplyTo,
      referencesRfcIds: headers.references,
      scheduledFor: item.notBefore ?? null,
    }
    const outboundId = await opsDb.$transaction(async (tx) => {
      await setActor(tx, input.actor)
      const existing = await tx.outboundEmail.findUnique({
        where: { idempotencyKey },
        select: { id: true, status: true },
      })
      if (existing) {
        if (existing.status === 'draft')
          await tx.outboundEmail.update({ where: { id: existing.id }, data: content })
        return existing.status === 'draft' ? existing.id : null
      }
      const row = await tx.outboundEmail.create({
        data: {
          ...content,
          channel: 'gmail',
          kind: input.kind,
          mailboxId: env.mailboxId,
          fromAlias: env.fromAlias,
          status: 'draft',
          idempotencyKey,
          enquiryId: r.rfq.enquiryId,
          companyId: r.supplierId,
          contactId: r.contactId,
          subjectType: 'supplier_rfq_recipient',
          subjectId: r.id,
          createdById: input.actor.kind === 'user' ? input.actor.id : null,
        },
        select: { id: true },
      })
      await tx.outboundEmail.update({
        where: { id: row.id },
        data: { proposedRfcMessageId: proposedMessageId(row.id) },
      })
      return row.id
    }, TX_OPTIONS)
    out.push({ recipientId: r.id, outboundId, passed: check.passed, reason: check.reason })
  }
  return out
}

const draftSelect = {
  id: true,
  subjectId: true,
  subject: true,
  bodyText: true,
  bodyHtml: true,
  toAddresses: true,
  ccAddresses: true,
  mailboxId: true,
  scheduledFor: true,
  mailbox: { select: { address: true } },
  attachments: {
    orderBy: { position: 'asc' },
    select: { filename: true, file: { select: { sha256: true } } },
  },
} satisfies Prisma.OutboundEmailSelect

type DraftRow = Prisma.OutboundEmailGetPayload<{ select: typeof draftSelect }>

async function hashPasses(o: DraftRow): Promise<boolean> {
  const run = await runFor(
    contentHash({
      subject: o.subject,
      bodyText: o.bodyText,
      bodyHtml: o.bodyHtml,
      to: o.toAddresses,
      cc: o.ccAddresses,
      attachments: o.attachments.map((a) => ({ fileName: a.filename, sha256: a.file.sha256 })),
    }),
    'to_supplier'
  )
  return !!run && (run.passed || run.overridden)
}

export interface FollowUpRow {
  outboundId: string
  recipientId: string
  mailbox: string | null
  to: string
  cc: string
  subject: string
  bodyText: string
  notBefore: string | null
  passed: boolean
}

/** The drafts behind a card, each with whether a passing run covers its exact bytes. */
export async function followUpRows(outboundIds: readonly string[]): Promise<FollowUpRow[]> {
  if (!outboundIds.length) return []
  const rows = await opsDb.outboundEmail.findMany({
    where: { id: { in: [...outboundIds] } },
    select: draftSelect,
    orderBy: { createdAt: 'asc' },
  })
  const out: FollowUpRow[] = []
  for (const r of rows)
    out.push({
      outboundId: r.id,
      recipientId: r.subjectId ?? '',
      mailbox: r.mailbox?.address ?? null,
      to: r.toAddresses.join(', '),
      cc: r.ccAddresses.join(', '),
      subject: r.subject,
      bodyText: r.bodyText ?? '',
      notBefore: r.scheduledFor?.toISOString() ?? null,
      passed: await hashPasses(r),
    })
  return out
}

async function undoMinutes(): Promise<number> {
  return (await getSetting('undo')).sendWindowMinutes
}

/** The send undo window read inside a caller's transaction (never a second connection while one is held). */
export async function undoMinutesTx(
  tx: Pick<Prisma.TransactionClient, 'settingsEntry'>
): Promise<number> {
  const row = await tx.settingsEntry.findUnique({ where: { key: 'undo' }, select: { value: true } })
  const v = (row?.value as { sendWindowMinutes?: unknown } | null)?.sendWindowMinutes
  return typeof v === 'number' && v >= 1 && v <= 60 ? v : 5
}

/** Checks and moves the drafts to scheduled inside `tx`. Returns the send events (emit after the commit). */
async function moveToScheduled(
  tx: Prisma.TransactionClient,
  ids: readonly string[],
  o: {
    actionId: string
    basisHash: string | null
    decidedById: string | null
    now: Date
    undoUntil: Date
  }
): Promise<EffectEvent[]> {
  const moved = await tx.outboundEmail.updateMany({
    where: { id: { in: [...ids] }, status: 'draft' },
    data: {
      status: 'scheduled',
      undoUntil: o.undoUntil,
      approvedById: o.decidedById,
      approvedAt: o.decidedById ? o.now : null,
      actionId: o.actionId,
      basisHash: o.basisHash,
    },
  })
  if (moved.count !== ids.length)
    throw new SafeError('A draft changed while it was approved; open the card again.')
  const rows = await tx.outboundEmail.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, mailboxId: true },
  })
  return rows.map((m) => ({
    name: 'ops/mail.send.requested' as const,
    id: `send:${m.id}`,
    data: { outboundId: m.id, mailboxId: m.mailboxId, undoUntil: o.undoUntil.toISOString() },
  }))
}

async function assertAllPass(ids: readonly string[]): Promise<void> {
  const rows = await followUpRows(ids)
  if (rows.length !== ids.length) throw new SafeError('A draft is missing; open the card again.')
  const failing = rows.filter((r) => !r.passed)
  if (failing.length)
    throw new SafeError(
      `The identifier check has not passed for ${failing.map((r) => r.to).join(', ')}. Fix the draft and check it again.`
    )
}

/**
 * A person's approval of a many-email card. `onScheduled` writes what the card records with the send (chaser rows
 * scheduled, change status proposed → sending) in the same transaction.
 */
export async function scheduleFollowUps(input: {
  outboundIds: readonly string[]
  actionId: string
  basisHash: string | null
  decidedById: string
  now: Date
  onScheduled?: (tx: Prisma.TransactionClient) => Promise<void>
}): Promise<{ outboundIds: string[]; undoUntil: string }> {
  const ids = [...input.outboundIds]
  if (!ids.length) throw new SafeError('There is nothing to send on this card.')
  await assertAllPass(ids)
  const undoUntil = new Date(input.now.getTime() + (await undoMinutes()) * 60_000)
  const events = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.decidedById })
    const ev = await moveToScheduled(tx, ids, { ...input, undoUntil })
    await input.onScheduled?.(tx)
    return ev
  }, TX_OPTIONS)
  for (const e of events) await emitEventOrThrow(e as never)
  return { outboundIds: ids, undoUntil: undoUntil.toISOString() }
}

/**
 * The same inside an Assistant effect (Do and tell): the identifier runs were checked when the card was drafted
 * (verify), so the gate re-checks the exact bytes at send time. No person approved: approvedById stays null.
 */
export async function scheduleFollowUpsTx(
  tx: Prisma.TransactionClient,
  input: {
    outboundIds: readonly string[]
    actionId: string
    basisHash: string | null
    now: Date
    undoMinutes: number
    /** A person who chose on the card (a withdrawal's option); null when the Assistant acted alone. */
    decidedById?: string | null
  }
): Promise<EffectEvent[]> {
  const undoUntil = new Date(input.now.getTime() + input.undoMinutes * 60_000)
  return moveToScheduled(tx, input.outboundIds, {
    ...input,
    decidedById: input.decidedById ?? null,
    undoUntil,
  })
}

/** Undo inside the window: every queued row is cancelled and copied back as a draft (same key prefix + "undo"). */
export async function unscheduleFollowUps(
  actionId: string,
  now: Date,
  after?: (
    tx: Prisma.TransactionClient,
    copies: Array<{ from: string; to: string; recipientId: string | null }>
  ) => Promise<void>
): Promise<void> {
  const rows = await opsDb.outboundEmail.findMany({
    where: { actionId, status: { in: ['scheduled', 'held', 'waiting_for_mailbox'] } },
    select: {
      id: true,
      subjectId: true,
      subjectType: true,
      kind: true,
      channel: true,
      mailboxId: true,
      fromAlias: true,
      toAddresses: true,
      ccAddresses: true,
      subject: true,
      bodyText: true,
      bodyHtml: true,
      enquiryId: true,
      companyId: true,
      contactId: true,
      threadId: true,
      inReplyToRfcId: true,
      referencesRfcIds: true,
      scheduledFor: true,
      identifierCheck: true,
      idempotencyKey: true,
    },
  })
  for (const r of rows) {
    const res = await undoSend(r.id, { now: () => now })
    if (!res.success) throw new SafeError(res.error)
  }
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    const copies: Array<{ from: string; to: string; recipientId: string | null }> = []
    for (const r of rows) {
      const copy = await tx.outboundEmail.create({
        data: {
          channel: r.channel,
          kind: r.kind,
          mailboxId: r.mailboxId,
          fromAlias: r.fromAlias,
          toAddresses: r.toAddresses,
          ccAddresses: r.ccAddresses,
          subject: r.subject,
          bodyText: r.bodyText,
          bodyHtml: r.bodyHtml,
          status: 'draft',
          idempotencyKey: `${r.idempotencyKey}:undo:${now.getTime()}`,
          enquiryId: r.enquiryId,
          companyId: r.companyId,
          contactId: r.contactId,
          threadId: r.threadId,
          inReplyToRfcId: r.inReplyToRfcId,
          referencesRfcIds: r.referencesRfcIds,
          scheduledFor: r.scheduledFor,
          subjectType: r.subjectType,
          subjectId: r.subjectId,
          ...(r.identifierCheck
            ? { identifierCheck: r.identifierCheck as Prisma.InputJsonValue }
            : {}),
        },
        select: { id: true },
      })
      await tx.outboundEmail.update({
        where: { id: copy.id },
        data: { proposedRfcMessageId: proposedMessageId(copy.id) },
      })
      copies.push({ from: r.id, to: copy.id, recipientId: r.subjectId })
    }
    await after?.(tx, copies)
  }, TX_OPTIONS)
}

/**
 * The live drafts of a card, by its key prefix (an undo's copies keep the prefix): what an approval schedules. A
 * card stores its key, never the draft ids, so a card that came back after Undo sends the copies.
 */
export async function currentDraftIds(
  key: string,
  kind: FollowUpKind,
  db: Pick<Prisma.TransactionClient, 'outboundEmail'> = opsDb
): Promise<string[]> {
  const rows = await db.outboundEmail.findMany({
    where: { kind, status: 'draft', idempotencyKey: { startsWith: `${key}:` } },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  })
  return rows.map((r) => r.id)
}
