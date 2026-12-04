import MonthClose from '../../../../../components/money/MonthClose'
import { computeMonthClose } from '../../../../../server/money/month-close'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { month as monthParam, routeParam } from '../../../../../lib/route-params'

/** Board 206 · Month close (S27-T05): the month's figures, per-order margins, the checklist, the pack and the close. */
export default async function MoneyCloseMonthPage({
  params,
}: {
  params: Promise<{ month: string }>
}) {
  const { month } = await params
  const user = await requireOpsUser().catch(signInFor(`/money/close/${month}`))
  return (
    <MonthClose
      v={await computeMonthClose(routeParam(monthParam, month))}
      isOwner={user.role === 'owner'}
    />
  )
}
