import { PageHeader } from '@indus/ops-ui/shell'
import { T1Index } from '@indus/ops-ui/templates'
import Arrives from '../../../../components/skeleton/Arrives'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/** Report (T1, board 55). S33 builds it. */
export default async function ReportsPipelinePage() {
  await requireOpsUser().catch(signInFor(`/reports/pipeline`))
  return (
    <T1Index header={<PageHeader crumb="Reports" title="Pipeline & margin" />}>
      <Arrives sprint="S33" what="Board 55: open value by stage, forecast and margin." />
    </T1Index>
  )
}
