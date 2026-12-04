import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { orderTerms, type TermRow } from './documents'

/**
 * Board 38 "Terms on this order" · Change (S24-T02): a term changed for this order only, with a reason, before the
 * acknowledgement goes. The preset is never touched; the change is logged with who and why, and the OA prints it.
 */
export async function changeOrderTerm(
  by: { id: string; name?: string | null },
  i: { orderId: string; category: string; text: string; reason: string }
): Promise<TermRow[]> {
  const text = i.text.trim()
  const reason = i.reason.trim()
  if (text.length < 3) throw new SafeError('Write the term as it should print.')
  if (reason.length < 3) throw new SafeError('Say why it changes for this order.')
  const o = await opsDb.order.findUnique({
    where: { id: i.orderId },
    select: { stage: true, enquiryId: true },
  })
  if (!o) throw new SafeError('That order was not found.')
  if (o.stage !== 'confirmed')
    throw new SafeError('The acknowledgement has gone; terms change through an amendment.')
  const rows = await orderTerms(i.orderId)
  const at = rows.findIndex((r) => r.category === i.category)
  if (at === -1) throw new SafeError('That term is not on this order.')
  const before = rows[at]!.text
  const next = rows.map((r, k) =>
    k === at
      ? {
          ...r,
          text,
          source: 'order' as const,
          changedBy: by.name ?? null,
          changedAt: new Date().toISOString(),
          reason,
        }
      : r
  )
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: o.enquiryId,
        subjectType: 'order',
        subjectId: i.orderId,
        changes: [{ field: `terms.${i.category}`, before, after: text, kind: 'other' }],
        note: `Term changed for this order: ${reason}`,
      },
      (t) =>
        t.order.update({
          where: { id: i.orderId },
          data: { termsSnapshot: next as unknown as Prisma.InputJsonValue },
        })
    )
  }, TX_OPTIONS)
  return next
}
