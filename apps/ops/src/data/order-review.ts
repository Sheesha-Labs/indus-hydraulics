import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access'
import { getSetting } from '../server/settings/get'
import { REVIEW_SELECT, reviewCardOf, type ReviewCard } from './review'

/**
 * Board 194 · Won: one review for all order documents (S24-T01). Every card the win produced, one tab each: the
 * order acknowledgement and proforma (#26), each supplier PO (#28), each not-chosen note. "Approve all" covers the
 * cards the `orders` setting does not exclude — supplier POs are always approved one by one (§9.3).
 */
export const BUNDLE_KEYS = ['order_ack_proforma', 'supplier_pos', 'supplier_not_chosen_notice'] as const
const LABEL: Record<(typeof BUNDLE_KEYS)[number], string> = {
  order_ack_proforma: 'OA and PI',
  supplier_pos: 'PO',
  supplier_not_chosen_notice: 'Not chosen',
}

export interface OrderReview {
  orderRef: string
  orderId: string
  tabs: Array<{ actionId: string; label: string; state: string; excluded: boolean }>
  card: ReviewCard | null
  remaining: number
}

export async function getOrderReview(
  ref: string,
  user: Pick<OpsUser, 'id' | 'role' | 'canSeeMargins'>,
  actionId: string | null,
  now = new Date()
): Promise<OrderReview | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: { id: true, ref: true, enquiryId: true, supplierPos: { select: { id: true, supplier: { select: { name: true } } } } },
  })
  if (!o) return null
  const poIds = o.supplierPos.map((p) => p.id)
  const [rows, excludes] = await Promise.all([
    opsDb.assistantAction.findMany({
      where: {
        state: { in: ['proposed', 'later', 'queued', 'done'] },
        OR: [
          { actionKey: 'order_ack_proforma', subjectType: 'order', subjectId: o.id },
          { actionKey: 'supplier_pos', subjectType: 'supplier_po', subjectId: { in: poIds } },
          { actionKey: 'supplier_not_chosen_notice', enquiryId: o.enquiryId },
        ],
      },
      orderBy: { createdAt: 'asc' },
      ...REVIEW_SELECT,
    }),
    getSetting('orders')
      .then((s) => s.bundleApproveAllExcludes)
      .catch(() => ['supplier_po'] as const),
  ])
  const excluded = (key: string) => key === 'supplier_pos' && excludes.includes('supplier_po')
  const supplierOf = new Map(o.supplierPos.map((p) => [p.id, p.supplier.name]))
  const tabs = rows.map((r) => ({
    actionId: r.id,
    label:
      r.actionKey === 'supplier_pos'
        ? `PO · ${(supplierOf.get(r.subjectId ?? "") ?? 'supplier').split(/\s+/)[0]}`
        : LABEL[r.actionKey as (typeof BUNDLE_KEYS)[number]] ?? r.actionKey,
    state: r.state,
    excluded: excluded(r.actionKey),
  }))
  const pick = rows.find((r) => r.id === actionId) ?? rows.find((r) => r.state === 'proposed') ?? rows[0]
  return {
    orderRef: o.ref,
    orderId: o.id,
    tabs,
    card: pick ? reviewCardOf(pick, user, now) : null,
    remaining: tabs.filter((t) => ['proposed', 'later'].includes(t.state) && !t.excluded).length,
  }
}
