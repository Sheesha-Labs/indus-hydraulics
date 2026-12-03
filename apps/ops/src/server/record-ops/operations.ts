import 'server-only'
import {
  buildPreview,
  dedupeLines,
  partKey,
  remapQuoteLines,
  type EnquiryNode,
  type LineLike,
  type OperationGraph,
  type OperationPreview,
  type RecordOperationKindName,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { emitEvents } from '../../inngest/emit-batch'
import type { OpsEvent } from '../../inngest/emit'
import { TX_OPTIONS } from '../../lib/tx-options'
import { writeAudit } from '../../lib/audit'
import { allocateActionRef } from '../assistant/action-number'
import { setActor } from '../assistant/write-tracked'
import { allocateEnquiryRef } from '../enquiry/from-batch'
import { release } from '../numbering/allocate'
import {
  applyChanges,
  undoChanges,
  UndoConflict,
  type RowChange,
  type SnapshotEntry,
} from './engine'

/**
 * Link, move and merge (S31-T04, board 210, §4.6). Each operation: gather the graph, word the preview (ops-core
 * `buildPreview`), and on apply do every change in ONE transaction with its before-state snapshot, a record_operation
 * row (undo for 5 minutes), an Assistant log entry (link_move_merge, done; correctionOfId when it corrects the
 * Assistant's own link) and activity rows. Gmail is only touched by the labels job (ops/mail.linked after commit).
 * Follow-ups are never sent from here.
 */
export const UNDO_MS = 5 * 60_000

export type OperationInput =
  | { kind: 'move_message'; messageId: string; fromEnquiryId: string; toEnquiryId: string }
  | { kind: 'move_document'; documentId: string; toEnquiryId: string }
  | { kind: 'move_line'; lineId: string; toEnquiryId: string }
  | { kind: 'merge_enquiries'; survivorId: string; mergedId: string }
  | { kind: 'split_enquiry'; enquiryId: string; lineIds: string[] }

export interface Plan {
  preview: OperationPreview
  changes: RowChange[]
  sourceIds: string[]
  targetIds: string[]
  /** The enquiry the log entry sits on. */
  enquiryId: string
  /** The enquiries that get an activity row. */
  activityOn: string[]
  headline: string
  messageIds: string[]
  correctionOfId: string | null
  split?: { fromId: string; lineIds: string[] }
}

export class OperationRefused extends Error {}

type Tx = Prisma.TransactionClient | typeof opsDb

async function node(
  db: Tx,
  id: string
): Promise<EnquiryNode & { maxNo: number; clientRef: string | null }> {
  const e = await db.enquiry.findUnique({
    where: { id },
    select: {
      id: true,
      ref: true,
      clientId: true,
      clientRef: true,
      mergedIntoId: true,
      client: { select: { name: true } },
      _count: { select: { lines: true, orders: true } },
      quotations: { where: { sentAt: { not: null } }, select: { id: true } },
      lines: { orderBy: { no: 'desc' }, take: 1, select: { no: true } },
    },
  })
  if (!e) throw new OperationRefused('That enquiry is not here.')
  if (e.mergedIntoId) throw new OperationRefused(`${e.ref} was merged already.`)
  return {
    id: e.id,
    ref: e.ref,
    clientId: e.clientId,
    clientName: e.client?.name ?? null,
    sentQuotations: e.quotations.length,
    hasOrder: e._count.orders > 0,
    lines: e._count.lines,
    maxNo: e.lines[0]?.no ?? 0,
    clientRef: e.clientRef,
  }
}

async function queued(db: Tx, enquiryIds: string[]): Promise<number> {
  return db.outboundEmail.count({
    where: { enquiryId: { in: enquiryIds }, status: { in: ['scheduled', 'sending'] } },
  })
}

async function linesOf(db: Tx, enquiryId: string): Promise<LineLike[]> {
  const rows = await db.enquiryLine.findMany({
    where: { enquiryId },
    orderBy: { no: 'asc' },
    select: {
      id: true,
      no: true,
      description: true,
      qty: true,
      uom: true,
      part: { select: { partNoNorm: true } },
      clientPartNo: true,
    },
  })
  return rows.map((l) => ({
    id: l.id,
    no: l.no,
    partKey: l.part?.partNoNorm ?? (l.clientPartNo ? partKey(l.clientPartNo) : null),
    description: l.description,
    qty: l.qty.toString(),
    uom: l.uom,
  }))
}

const repoint = (
  table: RowChange['table'],
  ids: readonly string[],
  set: RowChange['set']
): RowChange[] => ids.map((id) => ({ table, id, set }))

export async function planOperation(input: OperationInput, db: Tx = opsDb): Promise<Plan> {
  switch (input.kind) {
    case 'move_message': {
      const from = await node(db, input.fromEnquiryId)
      const to = await node(db, input.toEnquiryId)
      const [links, quotes, msg] = await Promise.all([
        db.mailLink.findMany({
          where: { messageId: input.messageId, enquiryId: from.id, removedAt: null },
          select: { id: true, subjectType: true, subjectId: true, linkedBy: true, actionId: true },
        }),
        db.supplierQuote.findMany({
          where: { sources: { some: { messageId: input.messageId } }, enquiryId: from.id },
          select: {
            id: true,
            supplierRef: true,
            supplier: { select: { name: true } },
            lines: {
              select: {
                id: true,
                offeredDescription: true,
                offeredPartNo: true,
                part: { select: { partNoNorm: true } },
              },
            },
          },
        }),
        db.mailMessage.findUnique({
          where: { id: input.messageId },
          select: { subject: true, mailbox: { select: { role: true } } },
        }),
      ])
      if (!msg) throw new OperationRefused('That email is not here.')
      if (links.length === 0) throw new OperationRefused(`That email is not on ${from.ref}.`)
      const target = await linesOf(db, to.id)
      const changes: RowChange[] = []
      for (const l of links)
        changes.push({
          table: 'mail_link',
          id: l.id,
          set:
            l.subjectType === 'enquiry' && l.subjectId === from.id
              ? { enquiryId: to.id, subjectId: to.id }
              : { enquiryId: to.id },
        })
      const quoteViews = []
      for (const q of quotes) {
        changes.push({ table: 'supplier_quote', id: q.id, set: { enquiryId: to.id } })
        const remap = remapQuoteLines(
          q.lines.map((l) => ({
            id: l.id,
            partKey: l.part?.partNoNorm ?? (l.offeredPartNo ? partKey(l.offeredPartNo) : null),
            description: l.offeredDescription ?? '',
          })),
          target
        )
        for (const r of remap)
          if (r.targetLineId)
            changes.push({
              table: 'supplier_quote_line',
              id: r.quoteLineId,
              set: { enquiryLineId: r.targetLineId },
            })
        quoteViews.push({
          ref: q.supplierRef ?? 'quote',
          lines: q.lines.length,
          targetNos: remap
            .map((r) => target.find((t) => t.id === r.targetLineId)?.no)
            .filter((n): n is number => n !== undefined),
          unsure: remap.filter((r) => !r.targetLineId).length,
        })
      }
      const graph: OperationGraph = {
        kind: 'move_message',
        from,
        to,
        messageSide:
          msg.mailbox.role === 'client'
            ? 'client'
            : msg.mailbox.role === 'supplier'
              ? 'supplier'
              : 'other',
        quotes: quoteViews,
        supplierNames: quotes.map((q) => q.supplier.name),
        queuedSends: await queued(db, [from.id, to.id]),
      }
      const byAssistant = links.find((l) => l.linkedBy === 'assistant' && l.actionId)
      return {
        preview: buildPreview(graph),
        changes,
        sourceIds: [from.id, input.messageId],
        targetIds: [to.id],
        enquiryId: to.id,
        activityOn: [from.id, to.id],
        headline: `Email “${msg.subject ?? '(no subject)'}” moved from ${from.ref} to ${to.ref}`,
        messageIds: [input.messageId],
        correctionOfId: byAssistant?.actionId ?? null,
      }
    }

    case 'move_document': {
      const doc = await db.document.findUnique({
        where: { id: input.documentId },
        select: { id: true, number: true, kind: true, enquiryId: true },
      })
      if (!doc?.enquiryId) throw new OperationRefused('That document is not on an enquiry.')
      const from = await node(db, doc.enquiryId)
      const to = await node(db, input.toEnquiryId)
      const label = `${doc.kind.replace(/_/g, ' ')}${doc.number ? ` ${doc.number}` : ''}`
      return {
        preview: buildPreview({
          kind: 'move_document',
          from,
          to,
          documentLabel: label,
          queuedSends: await queued(db, [from.id, to.id]),
        }),
        changes: [{ table: 'document', id: doc.id, set: { enquiryId: to.id } }],
        sourceIds: [from.id, doc.id],
        targetIds: [to.id],
        enquiryId: to.id,
        activityOn: [from.id, to.id],
        headline: `${label} moved from ${from.ref} to ${to.ref}`,
        messageIds: [],
        correctionOfId: null,
      }
    }

    case 'move_line': {
      const line = await db.enquiryLine.findUnique({
        where: { id: input.lineId },
        select: { id: true, no: true, enquiryId: true },
      })
      if (!line) throw new OperationRefused('That line is not here.')
      const from = await node(db, line.enquiryId)
      const to = await node(db, input.toEnquiryId)
      return {
        preview: buildPreview({
          kind: 'move_line',
          from,
          to,
          queuedSends: await queued(db, [from.id, to.id]),
        }),
        changes: [
          {
            table: 'enquiry_line',
            id: line.id,
            set: { enquiryId: to.id, no: to.maxNo + 1, tradeGroupId: null },
          },
        ],
        sourceIds: [from.id, line.id],
        targetIds: [to.id],
        enquiryId: to.id,
        activityOn: [from.id, to.id],
        headline: `Line ${line.no} moved from ${from.ref} to ${to.ref}`,
        messageIds: [],
        correctionOfId: null,
      }
    }

    case 'merge_enquiries': {
      if (input.survivorId === input.mergedId)
        throw new OperationRefused('Choose two different enquiries.')
      const to = await node(db, input.survivorId)
      const from = await node(db, input.mergedId)
      const [mine, theirs] = await Promise.all([linesOf(db, to.id), linesOf(db, from.id)])
      const dedupe = dedupeLines(mine, theirs)
      const [links, docs, tasks, questions, rfqs, quotes, groups, notes, dupQuoteLines] =
        await Promise.all([
          db.mailLink.findMany({
            where: { enquiryId: from.id, removedAt: null },
            select: { id: true, subjectType: true, subjectId: true, messageId: true },
          }),
          db.document.findMany({ where: { enquiryId: from.id }, select: { id: true } }),
          db.task.findMany({ where: { enquiryId: from.id, status: 'open' }, select: { id: true } }),
          db.clientQuestion.findMany({ where: { enquiryId: from.id }, select: { id: true } }),
          db.supplierRfq.findMany({
            where: { enquiryId: from.id },
            select: { id: true, ref: true },
          }),
          db.supplierQuote.findMany({ where: { enquiryId: from.id }, select: { id: true } }),
          db.tradeGroup.findMany({ where: { enquiryId: from.id }, select: { id: true } }),
          db.notification.findMany({
            where: { enquiryId: from.id, resolvedAt: null },
            select: { id: true },
          }),
          db.supplierQuoteLine.findMany({
            where: { enquiryLineId: { in: dedupe.dropped.map((d) => d.line.id) } },
            select: { id: true, enquiryLineId: true },
          }),
        ])
      const changes: RowChange[] = []
      dedupe.kept.forEach((l, i) =>
        changes.push({
          table: 'enquiry_line',
          id: l.id,
          set: { enquiryId: to.id, no: to.maxNo + i + 1 },
        })
      )
      for (const q of dupQuoteLines) {
        const dup = dedupe.dropped.find((d) => d.line.id === q.enquiryLineId)!
        changes.push({
          table: 'supplier_quote_line',
          id: q.id,
          set: { enquiryLineId: dup.duplicateOf.id },
        })
      }
      for (const l of links)
        changes.push({
          table: 'mail_link',
          id: l.id,
          set:
            l.subjectType === 'enquiry' && l.subjectId === from.id
              ? { enquiryId: to.id, subjectId: to.id }
              : { enquiryId: to.id },
        })
      changes.push(
        ...repoint(
          'document',
          docs.map((d) => d.id),
          { enquiryId: to.id }
        )
      )
      changes.push(
        ...repoint(
          'task',
          tasks.map((d) => d.id),
          { enquiryId: to.id }
        )
      )
      changes.push(
        ...repoint(
          'client_question',
          questions.map((d) => d.id),
          { enquiryId: to.id }
        )
      )
      changes.push(
        ...repoint(
          'supplier_rfq',
          rfqs.map((d) => d.id),
          { enquiryId: to.id }
        )
      )
      changes.push(
        ...repoint(
          'supplier_quote',
          quotes.map((d) => d.id),
          { enquiryId: to.id }
        )
      )
      changes.push(
        ...repoint(
          'trade_group',
          groups.map((d) => d.id),
          { enquiryId: to.id }
        )
      )
      changes.push(
        ...repoint(
          'notification',
          notes.map((d) => d.id),
          { enquiryId: to.id }
        )
      )
      if (!to.clientRef && from.clientRef)
        changes.push({ table: 'enquiry', id: to.id, set: { clientRef: from.clientRef } })
      changes.push({
        table: 'enquiry',
        id: from.id,
        set: { stage: 'closed', closedAt: new Date().toISOString(), mergedIntoId: to.id },
      })
      const graph: OperationGraph = {
        kind: 'merge_enquiries',
        from,
        to,
        dedupe,
        rfqs: rfqs.map((r) => r.ref),
        clientRefs: [to.clientRef, from.clientRef].filter((x): x is string => !!x),
        queuedSends: await queued(db, [from.id, to.id]),
      }
      return {
        preview: buildPreview(graph),
        changes,
        sourceIds: [from.id],
        targetIds: [to.id],
        enquiryId: to.id,
        activityOn: [from.id, to.id],
        headline: `${from.ref} merged into ${to.ref}`,
        messageIds: [...new Set(links.map((l) => l.messageId))],
        correctionOfId: null,
      }
    }

    case 'split_enquiry': {
      const from = await node(db, input.enquiryId)
      const lines = await linesOf(db, from.id)
      const chosen = lines.filter((l) => input.lineIds.includes(l.id))
      return {
        preview: buildPreview({
          kind: 'split_enquiry',
          from,
          splitLines: chosen.map((l) => l.no),
          queuedSends: await queued(db, [from.id]),
        }),
        changes: [],
        sourceIds: [from.id],
        targetIds: [],
        enquiryId: from.id,
        activityOn: [from.id],
        headline: `${from.ref} split: ${chosen.length} line${chosen.length === 1 ? '' : 's'} to a new enquiry`,
        messageIds: [],
        correctionOfId: null,
        split: { fromId: from.id, lineIds: chosen.map((l) => l.id) },
      }
    }
  }
}

export interface Applied {
  operationId: string
  undoUntil: string
  newEnquiryRef?: string
}

/** Apply in one transaction; refused when the preview has a block. */
export async function applyOperation(
  input: OperationInput,
  actor: { id: string; role: 'owner' | 'helper' },
  now = new Date(),
  tx?: Prisma.TransactionClient
): Promise<Applied> {
  if (
    (input.kind === 'merge_enquiries' || input.kind === 'split_enquiry') &&
    actor.role !== 'owner'
  )
    throw new OperationRefused('Only the Owner merges or splits enquiries.')
  // In the caller's transaction when it has one (an idempotent action holds the pool's only connection, so a
  // second transaction would wait for itself), else in its own.
  const out = tx
    ? await applyInTx(tx, input, actor, now)
    : await opsDb.$transaction((t) => applyInTx(t, input, actor, now), {
        ...TX_OPTIONS,
        timeout: 15_000,
      })
  await notifyLabels(out.plan.messageIds, out.op.id)
  return {
    operationId: out.op.id,
    undoUntil: out.op.undoUntil.toISOString(),
    ...(out.created ? { newEnquiryRef: out.created.ref } : {}),
  }
}

async function applyInTx(
  tx: Prisma.TransactionClient,
  input: OperationInput,
  actor: { id: string; role: 'owner' | 'helper' },
  now: Date
) {
  await setActor(tx, { kind: 'user', id: actor.id })
  const plan = await planOperation(input, tx)
  if (plan.preview.blocks.length) throw new OperationRefused(plan.preview.blocks[0]!)
  let created: { enquiryId: string; ref: string } | null = null
  const changes = [...plan.changes]
  if (plan.split) {
    const src = await tx.enquiry.findUniqueOrThrow({
      where: { id: plan.split.fromId },
      select: {
        title: true,
        clientId: true,
        receivedVia: true,
        receivedAt: true,
        stage: true,
        ownerId: true,
      },
    })
    const id = crypto.randomUUID()
    const { ref } = await allocateEnquiryRef(tx, id, now)
    await tx.enquiry.create({
      data: {
        id,
        ref,
        title: src.title,
        clientId: src.clientId,
        receivedVia: src.receivedVia,
        receivedAt: src.receivedAt,
        stage: src.stage === 'new' ? 'new' : 'qualifying',
        ownerId: src.ownerId,
      },
    })
    created = { enquiryId: id, ref }
    plan.split.lineIds.forEach((lineId, i) =>
      changes.push({
        table: 'enquiry_line',
        id: lineId,
        set: { enquiryId: id, no: i + 1, tradeGroupId: null },
      })
    )
    plan.targetIds.push(id)
  }
  const snapshot: SnapshotEntry[] = await applyChanges(tx, changes)
  const ref = await allocateActionRef(tx, now)
  const action = await tx.assistantAction.create({
    data: {
      ref,
      actionKey: 'link_move_merge',
      levelAtTime: 'suggest',
      guardrails: [],
      enquiryId: plan.enquiryId,
      subjectType: 'enquiry',
      subjectId: plan.enquiryId,
      headline: created ? `${plan.headline} (${created.ref})` : plan.headline,
      reasons: [] as unknown as Prisma.InputJsonValue,
      checks: [] as unknown as Prisma.InputJsonValue,
      confidence: 'sure',
      inputs: { kind: input.kind, preview: plan.preview } as unknown as Prisma.InputJsonValue,
      state: 'done',
      decidedById: actor.id,
      decidedAt: now,
      doneAt: now,
      correctionOfId: plan.correctionOfId,
      surface: 'review',
      origin: 'manual',
      idempotencyKey: `link_move_merge:${ref}`,
    },
    select: { id: true },
  })
  const op = await tx.recordOperation.create({
    data: {
      kind: input.kind,
      actorId: actor.id,
      actionId: action.id,
      sourceIds: plan.sourceIds,
      targetIds: plan.targetIds,
      preview: plan.preview as unknown as Prisma.InputJsonValue,
      snapshot: snapshot as unknown as Prisma.InputJsonValue,
      createdIds: created as unknown as Prisma.InputJsonValue,
      appliedAt: now,
      undoUntil: new Date(now.getTime() + UNDO_MS),
    },
    select: { id: true, undoUntil: true },
  })
  // One activity row on each enquiry the operation touched (not on a new split enquiry: Undo deletes it).
  await writeAudit(
    tx,
    actor.id,
    plan.activityOn.map((enquiryId) => ({
      subjectType: 'enquiry' as const,
      subjectId: enquiryId,
      enquiryId,
      kind: 'link' as const,
      note: created ? `${plan.headline} (${created.ref})` : plan.headline,
      actionId: action.id,
    }))
  )
  return { op, plan, created }
}

async function notifyLabels(messageIds: readonly string[], operationId: string): Promise<void> {
  if (messageIds.length === 0) return
  const events: OpsEvent[] = messageIds.map((messageId) => ({
    name: 'ops/mail.linked',
    id: `mail-linked:${messageId}:${operationId}:${Date.now()}`,
    data: { messageId, actionId: null },
  }))
  await emitEvents(events).catch(() => 0)
}

/** Undo inside the window: every row back, created rows removed, the log entry marked undone. */
export async function undoOperation(
  id: string,
  actor: { id: string; role: 'owner' | 'helper' },
  now = new Date()
): Promise<void> {
  const messageIds = await opsDb.$transaction(
    async (tx) => {
      await setActor(tx, { kind: 'user', id: actor.id })
      const op = await tx.recordOperation.findUnique({ where: { id } })
      if (!op) throw new OperationRefused('That operation is not here.')
      if (op.actorId !== actor.id && actor.role !== 'owner')
        throw new OperationRefused('Only the person who did it, or the Owner, can undo it.')
      if (op.status !== 'applied' || now.getTime() >= op.undoUntil.getTime())
        throw new OperationRefused('The undo window has closed.')
      const snapshot = op.snapshot as unknown as SnapshotEntry[]
      await undoChanges(tx, snapshot)
      const created = op.createdIds as { enquiryId: string; ref: string } | null
      if (created) {
        await tx.$executeRaw`DELETE FROM ops.search_document WHERE "recordId" = ${created.enquiryId}::uuid`
        await tx.enquiry.delete({ where: { id: created.enquiryId } })
        // The number is given back as released (nothing left the building): ENQ may skip it.
        await release(tx as never, 'enquiry', created.ref, { outboundStatus: null })
      }
      await tx.recordOperation.update({ where: { id }, data: { status: 'undone', undoneAt: now } })
      if (op.actionId)
        await tx.assistantAction.update({ where: { id: op.actionId }, data: { state: 'reverted' } })
      return snapshot.filter((e) => e.table === 'mail_link').map((e) => e.id)
    },
    { ...TX_OPTIONS, timeout: 15_000 }
  )
  if (messageIds.length) {
    const links = await opsDb.mailLink.findMany({
      where: { id: { in: messageIds } },
      select: { messageId: true },
    })
    await notifyLabels([...new Set(links.map((l) => l.messageId))], `${id}:undo`)
  }
}

/** ops.record_operation.expire: close the undo windows that passed; strip snapshots older than 30 days. */
export async function expireOperations(
  now = new Date()
): Promise<{ expired: number; stripped: number }> {
  const expired = await opsDb.recordOperation.updateMany({
    where: { status: 'applied', undoUntil: { lt: now } },
    data: { status: 'expired' },
  })
  const stripped = await opsDb.recordOperation.updateMany({
    where: {
      appliedAt: { lt: new Date(now.getTime() - 30 * 86_400_000) },
      NOT: { snapshot: { equals: [] } },
    },
    data: { snapshot: [] },
  })
  return { expired: expired.count, stripped: stripped.count }
}

export { UndoConflict }
export type { RecordOperationKindName }
