import 'server-only'
import { opsDb } from '@indus/ops-db'
import { chainView, type ChainView } from '../server/orders/matching'

/** Board 71 (S24-T05): the order's sent POs and the chain of the one in view. */
export async function getOrderMatching(
  ref: string,
  poId: string | null
): Promise<{ orderRef: string; pos: Array<{ id: string; label: string; current: boolean; open: number }>; view: ChainView | null } | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      ref: true,
      supplierPos: {
        where: { status: { in: ['sent', 'acknowledged', 'in_production', 'ready', 'inspected', 'shipped', 'delivered', 'invoiced'] } },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          number: true,
          supplier: { select: { name: true } },
          _count: { select: { matchIssues: { where: { status: 'open' } } } },
        },
      },
    },
  })
  if (!o) return null
  const pick = o.supplierPos.find((p) => p.id === poId) ?? o.supplierPos[0]
  return {
    orderRef: o.ref,
    pos: o.supplierPos.map((p) => ({
      id: p.id,
      label: `${p.supplier.name.split(/\s+/)[0]} · ${p.number ?? 'PO'}`,
      current: p.id === pick?.id,
      open: p._count.matchIssues,
    })),
    view: pick ? await chainView(pick.id) : null,
  }
}
