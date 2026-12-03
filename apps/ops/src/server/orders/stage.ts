import 'server-only'
import {
  canOrderTransition,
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
