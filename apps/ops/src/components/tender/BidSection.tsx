import {
  fmtClock,
  fmtDayMonth,
  fmtWeekdayDay,
  TENDER_STATUS_WORD,
  type TenderStatusValue,
} from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { BidItemRow, TenderBidView } from '../../data/tender-bid'
import { ItemActions, OutcomeButtons, PackButtons, SubmissionForm } from './BidControls'

/**
 * Board 176 · Bid pack and submission (S32-T05): the pack's items and their status, Preview, Download ZIP and the
 * view's one primary "Download merged PDF"; after submission, the stage row and the follow-up rule. The rail is the
 * submission record (its own action, navy, so the page keeps one primary): method, time, receipt ref and file, or,
 * once submitted, what was recorded. The Assistant never logs in to a portal.
 */
const STAGES: TenderStatusValue[] = [
  'submitted',
  'under_evaluation',
  'clarification_requested',
  'awarded',
]

function chip(r: BidItemRow) {
  if (r.stale) return <Chip tone="warn" label="Changed" />
  switch (r.status) {
    case 'ready':
      return <Chip tone="ok" label="Ready" />
    case 'in_progress':
      return <Chip tone="warn" label={`${r.missingCount || 1} missing`} />
    case 'not_applicable':
      return <Chip tone="n" label="N/A" />
    default:
      return <Chip tone="bad" label="Missing" />
  }
}

export default function BidSection({ v, isOwner }: { v: TenderBidView; isOwner: boolean }) {
  const preparing = v.status === 'preparing'
  const columns: Column<BidItemRow>[] = [
    { key: 'label', label: 'Item', type: 'text', value: (r) => r.label },
    { key: 'detail', label: 'Detail', type: 'muted', value: (r) => r.detail },
    { key: 'status', label: 'Status', type: 'text', value: (r) => chip(r) },
    ...(preparing
      ? [
          {
            key: 'actions',
            label: '',
            srLabel: 'Item actions',
            type: 'text' as const,
            value: (r: BidItemRow) =>
              r.id && r.kind !== 'compliance_statement' && r.kind !== 'deviation_list' ? (
                <ItemActions enquiryRef={v.enquiryRef} itemId={r.id} label={r.label} />
              ) : null,
          },
        ]
      : []),
  ]
  return (
    <div data-built="tender-bid" className="grid grid-cols-[minmax(0,1fr)_400px] gap-5">
      <div className="flex min-w-0 flex-col gap-3">
        <section
          aria-label="Bid pack"
          className="rounded-io-card border-io-line bg-io-card overflow-hidden border"
        >
          <DataTable
            caption="Bid pack"
            bare
            hover={false}
            gridClass={
              preparing
                ? 'grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_110px_110px]'
                : 'grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_110px]'
            }
            columns={columns}
            rows={v.items}
            rowKey={(r) => r.id ?? `${r.kind}:${r.label}`}
          />
        </section>
        {v.building ? (
          <p className="text-io-ink-3 m-0 text-[12px]">
            Building the pack… the files appear when it is done.
          </p>
        ) : null}
        {v.build?.status === 'failed' ? (
          <p
            role="alert"
            className="bg-io-bad-tint text-io-bad rounded-io-ctl m-0 px-3 py-2 text-[12.5px]"
          >
            Bid pack v{v.build.version} stopped: {v.build.error ?? 'the build failed'}. Fix it and
            build again.
          </p>
        ) : v.build ? (
          <p className="text-io-ink-3 m-0 text-[12px]">
            Bid pack v{v.build.version} built
            {v.build.missing.length
              ? ` · ${v.build.missing.length} item${v.build.missing.length === 1 ? '' : 's'} missing`
              : ' · complete'}
            .
          </p>
        ) : null}
        <PackButtons
          enquiryRef={v.enquiryRef}
          pdfFileId={v.build?.status === 'done' ? v.build.pdfFileId : null}
          canBuild={preparing && !v.building}
          hasBuild={v.build?.status === 'done'}
        />
        <Card eyebrow="After submission">
          <ol
            className="m-0 flex list-none flex-wrap items-center gap-2 p-0"
            aria-label="Tender stages"
          >
            {STAGES.map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                {i ? (
                  <span aria-hidden="true" className="text-io-ink-3">
                    →
                  </span>
                ) : null}
                <Chip tone={v.status === s ? 'acc' : 'n'} label={TENDER_STATUS_WORD[s]} />
              </li>
            ))}
            <li className="flex items-center gap-2">
              <span aria-hidden="true" className="text-io-ink-3">
                /
              </span>
              <Chip tone={v.status === 'not_awarded' ? 'acc' : 'n'} label="Not awarded" />
            </li>
          </ol>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            Follow-up for tenders: no chasing before the award date
            {v.awardExpectedAt ? ` (expected ${fmtDayMonth(v.awardExpectedAt)})` : ''}.
          </p>
          {!preparing && !['awarded', 'not_awarded', 'withdrawn', 'missed'].includes(v.status) ? (
            <OutcomeButtons enquiryRef={v.enquiryRef} status={v.status} version={v.version} />
          ) : null}
        </Card>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <section
          aria-labelledby="submission-record"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
        >
          <h2 id="submission-record" className="io-eyebrow">
            Submission record
          </h2>
          {v.submittedAt ? (
            <dl className="border-io-line bg-io-paper rounded-io-ctl m-0 grid grid-cols-[90px_1fr] gap-y-1.5 border px-3.5 py-3 text-[12.5px]">
              <dt className="text-io-ink-3">Method</dt>
              <dd className="m-0 text-right">
                {v.submittedVia === 'portal'
                  ? 'Portal · posted by hand'
                  : v.submittedVia === 'email'
                    ? 'Email'
                    : 'Hand delivery'}
              </dd>
              <dt className="text-io-ink-3">When</dt>
              <dd className="m-0 text-right">
                {fmtWeekdayDay(v.submittedAt)} {fmtClock(v.submittedAt)} GST
              </dd>
              <dt className="text-io-ink-3">By</dt>
              <dd className="m-0 text-right">{v.submittedBy ?? '—'}</dd>
              <dt className="text-io-ink-3">Receipt</dt>
              <dd className="m-0 text-right">
                {v.receiptFileId ? (
                  <a
                    href={`/api/files/${v.receiptFileId}`}
                    className="text-io-accent io-focus rounded-io-tag hover:underline"
                  >
                    {v.receiptRef ?? 'File'}
                  </a>
                ) : (
                  (v.receiptRef ?? '—')
                )}
              </dd>
            </dl>
          ) : preparing ? (
            <SubmissionForm
              enquiryRef={v.enquiryRef}
              version={v.version}
              defaultMethod={v.submissionMethod}
              isOwner={isOwner}
            />
          ) : (
            <p className="text-io-ink-3 m-0 text-[12.5px]">
              {TENDER_STATUS_WORD[v.status as TenderStatusValue] ?? v.status}: nothing was
              submitted.
            </p>
          )}
          <p className="text-io-ink-3 m-0 text-[12px]">
            The Assistant can’t log in to portals; it prepares the pack and the record.
          </p>
        </section>
      </div>
    </div>
  )
}
