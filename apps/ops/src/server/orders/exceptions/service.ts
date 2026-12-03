import 'server-only'
import {
  canOrderExceptionTransition,
  exceptionLabel,
  TransitionRefused,
  type OrderExceptionKind,
  type OrderExceptionStatus,
} from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { requestAction } from '../../assistant/request'
import { setActor, writeTracked } from '../../assistant/write-tracked'

/**
 * S28-T01 · order exceptions: one row per thing that went wrong after a win, with its decision, computed effects and
 * the emails drafted for it. Every status move asks the machine (ops-core state/order-exception-state). Emails are
 * drafted as order_exception_email proposals (Draft and ask): stored on the exception, checked for identifiers in
 * the right direction, and sent through the send queue with the 5-minute undo once a person approves.
 */
type Actor = { kind: 'user'; id: string } | { kind: 'assistant' } | { kind: 'system' }
type Tx = Prisma.TransactionClient

export interface ExceptionEmailDraft {
  purpose: string
  /** sales@ in the client's thread, or purchase@ in the supplier PO's thread. */
  mailbox: 'sales' | 'purchase'
  supplierPoId: string | null
  to: string[]
  subject: string
  body: string
  kind: $Enums.OutboundKind
  /** The email states an amount to the client (a charge, a credit, a price): the Owner approves it. */
  statesClientAmount: boolean
}

export async function openException(
  tx: Tx,
  i: {
    orderId: string
    kind: OrderExceptionKind
    subjectType?: $Enums.RecordType | null
    subjectId?: string | null
    trigger:
      | 'manual'
      | 'mail'
      | 'inspection'
      | 'slip'
      | 'pod_remarks'
      | 'invoice_mismatch'
      | 'document_menu'
    sourceMessageId?: string | null
    title?: string
    actor: Actor
  }
): Promise<string> {
  const existing = await tx.orderException.findFirst({
    where: {
      orderId: i.orderId,
      kind: i.kind,
      subjectId: i.subjectId ?? null,
      status: { in: ['open', 'decided'] },
    },
    select: { id: true },
  })
  if (existing) return existing.id
  const o = await tx.order.findUniqueOrThrow({
    where: { id: i.orderId },
    select: { enquiryId: true, ref: true },
  })
  const row = await tx.orderException.create({
    data: {
      orderId: i.orderId,
      enquiryId: o.enquiryId,
      kind: i.kind,
      title: i.title ?? `${exceptionLabel(i.kind)} · ${o.ref}`,
      trigger: i.trigger,
      subjectType: i.subjectType ?? null,
      subjectId: i.subjectId ?? null,
      sourceMessageId: i.sourceMessageId ?? null,
      openedByKind: i.actor.kind,
      openedById: i.actor.kind === 'user' ? i.actor.id : null,
    },
    select: { id: true },
  })
  await writeTracked(
    tx,
    {
      actor: i.actor.kind === 'user' ? { kind: 'user', id: i.actor.id } : { kind: i.actor.kind },
      enquiryId: o.enquiryId,
      subjectType: 'order',
      subjectId: i.orderId,
      changes: [{ field: 'exception', before: null, after: i.kind, kind: 'decision' }],
      note: `${exceptionLabel(i.kind)} opened`,
    },
    async () => undefined
  )
  return row.id
}

async function move(
  tx: Tx,
  id: string,
  to: OrderExceptionStatus,
  actor: Actor,
  data: Prisma.OrderExceptionUncheckedUpdateManyInput = {},
  ctx: { withinUndo?: boolean; reason?: string | null } = {}
) {
  const e = await tx.orderException.findUniqueOrThrow({
    where: { id },
    select: { status: true, version: true, orderId: true, enquiryId: true },
  })
  const from = e.status as OrderExceptionStatus
  const c = canOrderExceptionTransition(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  await writeTracked(
    tx,
    {
      actor: actor.kind === 'user' ? { kind: 'user', id: actor.id } : { kind: actor.kind },
      enquiryId: e.enquiryId,
      subjectType: 'order_exception',
      subjectId: id,
      changes: [{ field: 'status', before: from, after: to, kind: 'status' }],
      note: ctx.reason ?? null,
    },
    async (t) => {
      const { count } = await t.orderException.updateMany({
        where: { id, version: e.version },
        data: { ...data, status: to, version: { increment: 1 }, updatedAt: new Date() },
      })
      if (!count) throw new TransitionRefused(from, to, 'The exception changed meanwhile; reload')
    }
  )
}

/** A person chooses an option: the decision and its effects are stored; the exception is decided. */
export async function decideException(
  by: { id: string },
  i: {
    exceptionId: string
    optionKey: string
    inputs: Record<string, unknown>
    effects: Record<string, unknown> | null
  }
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await decideInTx(tx, by, i)
  }, TX_OPTIONS)
}

/** decideException inside a caller's transaction; stored effects are merged, never dropped (drafts live there). */
export async function decideInTx(
  tx: Tx,
  by: { id: string },
  i: {
    exceptionId: string
    optionKey: string
    inputs: Record<string, unknown>
    effects: Record<string, unknown> | null
  }
): Promise<void> {
  const cur = await tx.orderException.findUniqueOrThrow({
    where: { id: i.exceptionId },
    select: { effects: true },
  })
  await move(
    tx,
    i.exceptionId,
    'decided',
    { kind: 'user', id: by.id },
    {
      decision: { optionKey: i.optionKey, inputs: i.inputs } as Prisma.InputJsonValue,
      ...(i.effects
        ? {
            effects: {
              ...((cur.effects ?? {}) as Record<string, unknown>),
              ...i.effects,
            } as Prisma.InputJsonValue,
          }
        : {}),
      decidedById: by.id,
      decidedAt: new Date(),
    }
  )
}

export async function resolveException(tx: Tx, exceptionId: string, actor: Actor): Promise<void> {
  await move(tx, exceptionId, 'resolved', actor, { resolvedAt: new Date() })
}

export async function cancelException(
  by: { id: string },
  i: { exceptionId: string; reason: string }
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await move(
      tx,
      i.exceptionId,
      'cancelled',
      { kind: 'user', id: by.id },
      {},
      { reason: i.reason }
    )
  }, TX_OPTIONS)
}

/** cancelException inside a caller's transaction (a reissue undone, S28-T07). */
export async function cancelInTx(
  tx: Tx,
  exceptionId: string,
  actor: Actor,
  reason: string
): Promise<void> {
  await move(tx, exceptionId, 'cancelled', actor, {}, { reason })
}

/** Store a drafted email on the exception and ask order_exception_email (Draft and ask) to propose it. */
export async function draftExceptionEmail(
  exceptionId: string,
  draft: ExceptionEmailDraft,
  requestedById: string | null
): Promise<void> {
  const e = await opsDb.orderException.findUnique({
    where: { id: exceptionId },
    select: { orderId: true, enquiryId: true, effects: true, status: true },
  })
  if (!e || ['resolved', 'cancelled'].includes(e.status))
    throw new SafeError('That exception is closed.')
  const effects = (e.effects ?? {}) as { emails?: ExceptionEmailDraft[] }
  const emails = [...(effects.emails ?? []).filter((x) => x.purpose !== draft.purpose), draft]
  await opsDb.orderException.update({
    where: { id: exceptionId },
    data: { effects: { ...effects, emails } as unknown as Prisma.InputJsonValue },
  })
  await requestAction({
    actionKey: 'order_exception_email',
    subjectType: 'order_exception',
    subjectId: exceptionId,
    enquiryId: e.enquiryId,
    trigger: requestedById ? 'person' : 'system',
    origin: 'live',
    sourceVersion: `${draft.purpose}:${Date.now()}`,
    ...(requestedById ? { requestedById } : {}),
  })
}

export interface ExceptionSummary {
  id: string
  kind: OrderExceptionKind
  status: OrderExceptionStatus
  title: string
  decision: { optionKey: string; inputs: Record<string, unknown> } | null
  emails: Array<ExceptionEmailDraft & { state: string | null; actionId: string | null }>
  createdAt: string
}

/** The latest open (or decided) exception of a kind on an order, or the latest closed one. */
export async function latestException(
  orderRef: string,
  kind: OrderExceptionKind
): Promise<{ orderId: string; exception: ExceptionSummary | null } | null> {
  const o = await opsDb.order.findUnique({ where: { ref: orderRef }, select: { id: true } })
  if (!o) return null
  const e = await opsDb.orderException.findFirst({
    where: { orderId: o.id, kind },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
  })
  if (!e) return { orderId: o.id, exception: null }
  const drafts = ((e.effects ?? {}) as { emails?: ExceptionEmailDraft[] }).emails ?? []
  const actions = drafts.length
    ? await opsDb.assistantAction.findMany({
        where: { actionKey: 'order_exception_email', subjectId: e.id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, state: true, inputs: true },
      })
    : []
  return {
    orderId: o.id,
    exception: {
      id: e.id,
      kind: e.kind as OrderExceptionKind,
      status: e.status as OrderExceptionStatus,
      title: e.title,
      decision: (e.decision ?? null) as ExceptionSummary['decision'],
      emails: drafts.map((d) => {
        const a = actions.find(
          (x) => (x.inputs as { purpose?: string } | null)?.purpose === d.purpose
        )
        return { ...d, state: a?.state ?? null, actionId: a?.id ?? null }
      }),
      createdAt: e.createdAt.toISOString(),
    },
  }
}
