import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { PageHeader } from '@indus/ops-ui/shell'
import ImportProgress, { PauseButton } from '../../../../components/history-import/ImportProgress'
import ImportSetup from '../../../../components/history-import/ImportSetup'
import WizardSkeleton from '../../../../components/skeleton/WizardSkeleton'
import { getImportProgress, getImportSetup } from '../../../../data/history-import'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Boards 116–121 · History import (T9, S20). One dispatcher for the six P07 routes (05 §6.1):
 *   /history-import                               116 setup (or the running job's progress)
 *   /history-import/<jobId>                       117 progress
 *   /history-import/<jobId>/review/companies      118
 *   /history-import/<jobId>/review/enquiries      119
 *   /history-import/<jobId>/review/prices         120
 *   /history-import/<jobId>/summary               121
 * Every page calls requireOpsUser(); Owner and Helper set up, start, pause and review; only the Owner undoes (checked
 * in the action). Breadcrumb "Settings / Data / History import".
 */
const segments = z.union([
  z.tuple([]),
  z.tuple([z.uuid()]),
  z.tuple([z.uuid(), z.literal('review'), z.enum(['companies', 'enquiries', 'prices'])]),
  z.tuple([z.uuid(), z.literal('summary')]),
])

export default async function HistoryImportPage({
  params,
}: {
  params: Promise<{ step?: string[] }>
}) {
  const { step } = await params
  const user = await requireOpsUser().catch(
    signInFor(`/history-import${step?.length ? `/${step.join('/')}` : ''}`)
  )
  const parsed = segments.safeParse(step ?? [])
  if (!parsed.success) notFound()
  const seg = parsed.data
  if (seg.length === 0) {
    const data = await getImportSetup(user)
    if (data.activeJobId) redirect(`/history-import/${data.activeJobId}`)
    return (
      <div data-template="T9" className="flex min-h-screen min-w-0 flex-col">
        <PageHeader crumb="Settings / Data / History import" title="Bring in the history" />
        <ImportSetup data={data} />
      </div>
    )
  }
  if (seg.length === 1) {
    const p = await getImportProgress(seg[0])
    if (!p) notFound()
    if (p.status === 'draft') redirect('/history-import')
    const title =
      p.status === 'running'
        ? `Import running · ${p.percent}%`
        : p.status === 'paused'
          ? `Import paused · ${p.percent}%`
          : p.status === 'undone'
            ? 'Import undone'
            : 'Import read · ready to review'
    return (
      <div data-template="T9" className="flex min-h-screen min-w-0 flex-col">
        <PageHeader
          crumb="Settings / Data / History import"
          title={title}
          actions={<PauseButton p={p} />}
        />
        <ImportProgress p={p} />
      </div>
    )
  }
  return (
    <WizardSkeleton
      title="Bring in your history"
      steps={['Choose', 'Import', 'Review']}
      sprint="S20"
      what="Boards 117 to 121: progress, review and the summary."
    />
  )
}
