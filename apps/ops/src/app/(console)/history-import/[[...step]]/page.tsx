import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { PageHeader } from '@indus/ops-ui/shell'
import Link from 'next/link'
import { LinkTabs } from '@indus/ops-ui/controls'
import { Check } from '@indus/ops-ui/status'
import AcceptSureButton from '../../../../components/history-import/AcceptSureButton'
import ImportProgress, { PauseButton } from '../../../../components/history-import/ImportProgress'
import ReviewCompanies from '../../../../components/history-import/ReviewCompanies'
import ImportSummary from '../../../../components/history-import/ImportSummary'
import ReviewEnquiries from '../../../../components/history-import/ReviewEnquiries'
import ReviewPrices from '../../../../components/history-import/ReviewPrices'
import { importSummary } from '../../../../server/import/summary'
import {
  getReviewCompanies,
  getReviewEnquiries,
  getReviewPrices,
} from '../../../../data/history-import-review'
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

const SOURCE_WORD: Record<string, string> = {
  gmail_sent: 'sales@ Sent',
  zoho: 'Zoho',
  legacy_admin: 'old admin',
  history_import: 'dropped files',
}
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Dubai',
})

export default async function HistoryImportPage({
  params,
  searchParams,
}: {
  params: Promise<{ step?: string[] }>
  searchParams: Promise<{ tab?: string; part?: string }>
}) {
  const { step } = await params
  const { tab, part } = await searchParams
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
  if (seg.length === 3 && seg[2] === 'companies') {
    const t = tab === 'suppliers' ? 'suppliers' : tab === 'merge' ? 'merge' : 'clients'
    const d = await getReviewCompanies(seg[0], t)
    const base = `/history-import/${seg[0]}/review/companies`
    return (
      <div data-template="T9" className="flex min-h-screen min-w-0 flex-col">
        <PageHeader
          crumb="Settings / Data / History import"
          title="Review companies"
          meta={`${d.counts.proposed.toLocaleString('en-US')} proposed · ${d.counts.sure.toLocaleString('en-US')} Sure · ${d.counts.toCheck.toLocaleString('en-US')} to check`}
          actions={<AcceptSureButton jobId={seg[0]} entity="company" count={d.counts.sure} />}
          tabs={
            <LinkTabs
              aria-label="Company kind"
              tabsStyle="pane"
              active={t}
              items={[
                {
                  key: 'clients',
                  label: 'Clients',
                  count: d.tabs.clients,
                  href: `${base}?tab=clients`,
                },
                {
                  key: 'suppliers',
                  label: 'Suppliers',
                  count: d.tabs.suppliers,
                  href: `${base}?tab=suppliers`,
                },
                {
                  key: 'merge',
                  label: 'Merge pairs',
                  count: d.tabs.merge,
                  href: `${base}?tab=merge`,
                },
              ]}
            />
          }
        />
        <ReviewCompanies
          jobId={seg[0]}
          rows={d.rows}
          pairs={d.pairs}
          notACompany={d.notACompany}
          companies={d.companies}
        />
      </div>
    )
  }
  if (seg.length === 3 && seg[2] === 'enquiries') {
    const d = await getReviewEnquiries(seg[0])
    return (
      <div data-template="T9" className="flex min-h-screen min-w-0 flex-col">
        <PageHeader
          crumb="Settings / Data / History import"
          title="Review enquiries and quotations"
          actions={<AcceptSureButton jobId={seg[0]} entity="enquiry" count={d.sure} />}
        />
        {d.numbering ? (
          <p
            className="border-io-line m-0 flex items-center gap-2.5 border-b px-7 py-3 text-[13px]"
            role="status"
          >
            <Check mark="ok" label="Evidence" />
            Highest INDUS/Q found:{' '}
            <span className="font-medium tabular-nums">{d.numbering.max}</span> (
            {SOURCE_WORD[d.numbering.source] ?? d.numbering.source}
            {d.numbering.at ? `, ${DAY.format(new Date(d.numbering.at))}` : ''}) → next{' '}
            <span className="font-medium tabular-nums">{d.numbering.max + 1}</span>
            <Link className="io-focus text-io-accent ml-auto" href="/settings/numbering">
              Settings → Numbering ↗
            </Link>
          </p>
        ) : null}
        {d.companiesWaiting ? (
          <p className="text-io-ink-2 m-0 px-7 pt-3 text-[12.5px]">
            {d.companiesWaiting} Sure companies are still to accept; enquiries reference their
            clients.
          </p>
        ) : null}
        <ReviewEnquiries jobId={seg[0]} rows={d.rows} />
      </div>
    )
  }
  if (seg.length === 3 && seg[2] === 'prices') {
    const d = await getReviewPrices(seg[0], part ?? null)
    return (
      <div data-template="T9" className="flex min-h-screen min-w-0 flex-col">
        <PageHeader
          crumb="Settings / Data / History import"
          title="Review price history"
          meta={`${d.prices.toLocaleString('en-US')} prices · ${d.partNumbers.toLocaleString('en-US')} part numbers`}
          actions={<AcceptSureButton jobId={seg[0]} entity="part" count={d.sure} />}
        />
        <ReviewPrices jobId={seg[0]} parts={d.parts} selected={d.selected} />
      </div>
    )
  }
  if (seg.length === 2) {
    const s = await importSummary(seg[0])
    if (!s) notFound()
    const at = s.job.finishedAt
      ? new Intl.DateTimeFormat('en-GB', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'Asia/Dubai',
        }).format(new Date(s.job.finishedAt))
      : null
    return (
      <div data-template="T9" className="flex min-h-screen min-w-0 flex-col">
        <PageHeader
          crumb="Settings / Data / History import"
          title={s.job.status === 'undone' ? 'Import undone' : 'Import finished'}
          chip={
            s.job.status === 'undone'
              ? { label: 'Undone', tone: 'n' }
              : { label: `Done${at ? ` · ${at}` : ''}`, tone: 'ok' }
          }
        />
        <ImportSummary s={s} isOwner={user.role === 'owner'} />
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
