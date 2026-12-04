import { PageHeader } from '@indus/ops-ui/shell'
import { T1Index } from '@indus/ops-ui/templates'
import Arrives from '../../../../components/skeleton/Arrives'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/** Report (T1, board 54). S33 builds it. */
export default async function ReportsWinlossPage() {
  await requireOpsUser().catch(signInFor(`/reports/winloss`))
  return (
    <T1Index header={<PageHeader crumb="Reports" title="Win & loss" />}>
      <Arrives sprint="S33" what="Board 54: outcomes by reason, category and client." />
    </T1Index>
  )
}
