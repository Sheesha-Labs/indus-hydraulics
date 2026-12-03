import 'server-only'
import { opsDb } from '@indus/ops-db'
import { approve, type Decider } from '../assistant/decisions'
import { SafeError } from '../../lib/safe-message'
import { getSetting } from '../settings/get'

/**
 * Board 194 "Approve all n remaining" (S24-T01): the Owner approves every waiting card of the won order that the
 * `orders` setting does not exclude, one at a time through the same approval as Review (each keeps its own undo).
 * Supplier POs are excluded by default (§9.3) and are approved one by one.
 */
export async function approveBundle(
  orderId: string,
  user: Decider,
  now = new Date()
): Promise<{ approved: number; skipped: number; errors: string[] }> {
  if (user.role !== 'owner') throw new SafeError('Only the Owner approves the order documents.')
  const o = await opsDb.order.findUnique({
    where: { id: orderId },
    select: { enquiryId: true, supplierPos: { select: { id: true } } },
  })
  if (!o) throw new SafeError('That order was not found.')
  const excludes = await getSetting('orders')
    .then((s) => s.bundleApproveAllExcludes)
    .catch(() => ['supplier_po'] as const)
  const rows = await opsDb.assistantAction.findMany({
    where: {
      state: { in: ['proposed', 'later'] },
      OR: [
        { actionKey: 'order_ack_proforma', subjectType: 'order', subjectId: orderId },
        {
          actionKey: 'supplier_pos',
          subjectType: 'supplier_po',
          subjectId: { in: o.supplierPos.map((p) => p.id) },
        },
        { actionKey: 'supplier_not_chosen_notice', enquiryId: o.enquiryId },
      ],
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, version: true, actionKey: true },
  })
  let approved = 0
  let skipped = 0
  const errors: string[] = []
  for (const r of rows) {
    if (r.actionKey === 'supplier_pos' && excludes.includes('supplier_po')) {
      skipped += 1
      continue
    }
    try {
      await approve({ actionId: r.id, version: r.version }, user, now)
      approved += 1
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'A card could not be approved')
    }
  }
  return { approved, skipped, errors }
}
