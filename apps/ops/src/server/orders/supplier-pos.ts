import 'server-only'
import {
  canSupplierPoTransition,
  TransitionRefused,
  type SupplierPoContext,
  type SupplierPoStatus,
} from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'
import { writeTracked } from '../assistant/write-tracked'

/**
 * The one writer of `supplier_po.status` (S24-T06): every move asks the machine (`ops-core/state/supplier-po`)
 * and is recorded with the actor and the action, in the caller's transaction. A guard test fails the build if
 * another file writes the status.
 */
type Tx = Prisma.TransactionClient
type Actor =
  | { kind: 'user'; id: string; role: 'owner' | 'helper' }
  | { kind: 'assistant' }
  | { kind: 'system' }

export interface PoStatusChange {
  poId: string
  to: SupplierPoStatus
  actor: Actor
  actionId?: string | null
  ctx?: Omit<
    SupplierPoContext,
    'actor' | 'orderStage' | 'holdUntilClientAdvance' | 'inspectionRequired'
  >
  note?: string | null
  /** Other columns that move with the status (approvedAt, number, sentAt, cancelReason …). */
  data?: Omit<Prisma.SupplierPoUncheckedUpdateManyInput, 'status' | 'version'>
}

export async function changeSupplierPoStatus(tx: Tx, c: PoStatusChange): Promise<SupplierPoStatus> {
  const po = await tx.supplierPo.findUniqueOrThrow({
    where: { id: c.poId },
    select: {
      status: true,
      version: true,
      holdUntilClientAdvance: true,
      inspectionRequired: true,
      order: { select: { enquiryId: true, stage: true } },
    },
  })
  const from = po.status as SupplierPoStatus
  const check = canSupplierPoTransition(from, c.to, {
    ...c.ctx,
    actor: c.actor.kind === 'user' ? { kind: 'user', role: c.actor.role } : { kind: c.actor.kind },
    orderStage: po.order.stage,
    holdUntilClientAdvance: po.holdUntilClientAdvance,
    inspectionRequired: po.inspectionRequired,
  })
  if (!check.ok) throw new TransitionRefused(from, c.to, check.reason)
  await writeTracked(
    tx,
    {
      actor: c.actor.kind === 'user' ? { kind: 'user', id: c.actor.id } : { kind: c.actor.kind },
      actionId: c.actionId ?? null,
      enquiryId: po.order.enquiryId,
      subjectType: 'supplier_po',
      subjectId: c.poId,
      changes: [{ field: 'status', before: from, after: c.to, kind: 'status' }],
      note: c.note ?? c.ctx?.reason ?? null,
    },
    async (t) => {
      const { count } = await t.supplierPo.updateMany({
        where: { id: c.poId, version: po.version },
        data: { ...c.data, status: c.to, version: { increment: 1 } },
      })
      if (count === 0) throw new TransitionRefused(from, c.to, 'The PO changed meanwhile; reload')
    }
  )
  return from
}
