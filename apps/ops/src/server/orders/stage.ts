import 'server-only'
import {
  canOrderTransition,
  orderStageFromShipments,
  TransitionRefused,
  type OrderStage,
  type OrderTransitionContext,
} from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'
import { writeTracked } from '../assistant/write-tracked'

/**
 * Moving an order (S24): every write of `order.stage` asks the S22 machine and is recorded, in the caller's
 * transaction, with an optimistic version.
 */
type Actor = { kind: 'user'; id: string } | { kind: 'assistant' } | { kind: 'system' }

export async function changeOrderStage(
  tx: Prisma.TransactionClient,
  c: {
    orderId: string
    to: OrderStage
    ctx?: OrderTransitionContext
    actor: Actor
    actionId?: string | null
    note?: string | null
  }
): Promise<OrderStage> {
  const o = await tx.order.findUniqueOrThrow({
    where: { id: c.orderId },
    select: { stage: true, version: true, enquiryId: true },
  })
  const from = o.stage as OrderStage
  const check = canOrderTransition(from, c.to, c.ctx ?? {})
  if (!check.ok) throw new TransitionRefused(from, c.to, check.reason)
  await writeTracked(
    tx,
    {
      actor: c.actor,
      actionId: c.actionId ?? null,
      enquiryId: o.enquiryId,
      subjectType: 'order',
      subjectId: c.orderId,
      changes: [{ field: 'stage', before: from, after: c.to, kind: 'status' }],
      note: c.note ?? null,
    },
    async (t) => {
      const { count } = await t.order.updateMany({
        where: { id: c.orderId, version: o.version },
        data: { stage: c.to, stageChangedAt: new Date(), version: { increment: 1 } },
      })
      if (count === 0)
        throw new TransitionRefused(from, c.to, 'The order changed meanwhile; reload')
    }
  )
  return from
}

const FORWARD: readonly OrderStage[] = ['freight', 'shipped', 'delivered', 'invoiced', 'paid']

/**
 * S26-T05: move a shipped order to the stage its shipments and invoices imply (orderStageFromShipments: the least
 * advanced open shipment), one allowed step at a time, never backwards. Returns the stage it ends at.
 */
export async function syncOrderStageFromShipments(
  tx: Prisma.TransactionClient,
  orderId: string,
  actor: Actor,
  actionId: string | null = null
): Promise<OrderStage> {
  const o = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      stage: true,
      shipments: { select: { id: true, status: true, podDocumentId: true } },
      clientInvoices: { select: { kind: true, status: true, shipmentId: true } },
    },
  })
  const target = orderStageFromShipments({ shipments: o.shipments, invoices: o.clientInvoices })
  let stage = o.stage as OrderStage
  if (!target || !FORWARD.includes(stage)) return stage
  while (FORWARD.indexOf(stage) < FORWARD.indexOf(target)) {
    const next = FORWARD[FORWARD.indexOf(stage) + 1]!
    await changeOrderStage(tx, {
      orderId,
      to: next,
      ctx: { allShipped: true, allDelivered: true, allInvoiced: true, allPaid: true },
      actor,
      actionId,
      note: 'Follows its shipments',
    })
    stage = next
  }
  return stage
}
