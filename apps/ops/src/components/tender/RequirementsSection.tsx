import { REQUIREMENT_PREFIX, REQUIREMENT_STATUS_WORD, evidenceLabel } from '@indus/ops-core'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { Route } from 'next'
import Link from 'next/link'
import type { RequirementRow, TenderRequirementsView } from '../../data/tender-requirements'
import RenewalNoticeButton from './RenewalNoticeButton'
import RequirementStatusControl from './RequirementStatusControl'
import TenderDocsCard from './TenderDocsCard'

/**
 * Board 173 · Tender requirements (S32-T02): every requirement with its evidence, its source (the page link opens
 * the Why? drawer on the highlighted passage) and its status; the summary line; the company documents judged
 * against closing and the bid validity, and the one decision a lapsing document needs. No primary: the renewal
 * notice is the only button-styled action.
 */
const TONE = { ready: 'ok', missing: 'bad', in_progress: 'warn', not_applicable: 'n' } as const

function label(r: RequirementRow): string {
  const p = REQUIREMENT_PREFIX[r.category]
  return p && !r.text.toLowerCase().startsWith(p.toLowerCase()) ? `${p} · ${r.text}` : r.text
}

export default function RequirementsSection({
  v,
  reviewHref,
  editable,
}: {
  v: TenderRequirementsView
  reviewHref: string
  editable: boolean
}) {
  const columns: Column<RequirementRow>[] = [
    {
      key: 'requirement',
      label: 'Requirement',
      type: 'text',
      value: (r) => label(r),
      sub: (r) => r.note ?? undefined,
    },
    {
      key: 'evidence',
      label: 'Evidence',
      type: 'muted',
      value: (r) =>
        r.status === 'ready' && r.onFile ? 'Ready' : evidenceLabel(r.evidenceKind, r.onFile),
    },
    {
      key: 'source',
      label: 'Source',
      type: 'text',
      value: (r) =>
        r.source?.href ? (
          <Link
            href={r.source.href as Route}
            scroll={false}
            className="text-io-accent io-focus rounded-io-tag hover:underline"
          >
            {r.source.label} ↗
          </Link>
        ) : (
          (r.source?.label ?? '—')
        ),
    },
    {
      key: 'status',
      label: 'Status',
      type: 'text',
      value: (r) => <Chip tone={TONE[r.status]} label={REQUIREMENT_STATUS_WORD[r.status]} />,
    },
    ...(editable
      ? [
          {
            key: 'change',
            label: '',
            srLabel: 'Change status',
            type: 'text' as const,
            value: (r: RequirementRow) => (
              <RequirementStatusControl
                enquiryRef={v.enquiryRef}
                requirementId={r.id}
                status={r.status}
                label={label(r)}
              />
            ),
          },
        ]
      : []),
  ]
  const lapsing = v.companyDocs.find((d) => d.validity === 'lapses_during_validity')
  return (
    <div data-built="tender-requirements" className="grid grid-cols-[minmax(0,1fr)_400px] gap-5">
      <div className="flex min-w-0 flex-col gap-3">
        {v.reading || v.questionsWaiting ? (
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            {v.reading
              ? `Reading ${v.reading} document${v.reading === 1 ? '' : 's'}… the rows appear when done. `
              : ''}
            {v.questionsWaiting ? (
              <>
                {v.questionsWaiting} question{v.questionsWaiting === 1 ? '' : 's'} about the
                documents wait in{' '}
                <Link
                  href={reviewHref as Route}
                  className="text-io-accent io-focus rounded-io-tag underline underline-offset-2"
                >
                  Review
                </Link>
                .
              </>
            ) : null}
          </p>
        ) : null}
        <section
          aria-label="Tender requirements"
          className="rounded-io-card border-io-line bg-io-card overflow-hidden border"
        >
          <DataTable
            caption="Tender requirements"
            bare
            hover={false}
            gridClass={
              editable
                ? 'grid-cols-[minmax(0,1.7fr)_110px_110px_100px_150px]'
                : 'grid-cols-[minmax(0,1.9fr)_120px_120px_110px]'
            }
            columns={columns}
            rows={v.rows}
            rowKey={(r) => r.id}
            empty={
              <p className="text-io-ink-3 m-0 px-[14px] py-6 text-[12.5px]">
                No requirements yet. Drop the tender documents on the right; each is read with its
                pages.
              </p>
            }
          />
        </section>
        <p className="text-io-ink-3 m-0 text-[12px]">{v.summary}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <section
          aria-labelledby="company-docs"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2.5 border px-[18px] py-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="company-docs" className="io-eyebrow">
              Company documents · P23
            </h2>
            <Link
              href={'/settings/documents' as Route}
              className="text-io-accent io-focus rounded-io-tag text-[12px] font-medium hover:underline"
            >
              All
            </Link>
          </div>
          {v.companyDocs.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {v.companyDocs.map((d) => (
                <li
                  key={d.id}
                  className="border-io-line flex items-start justify-between gap-3 border-t py-3"
                >
                  <span className="flex min-w-0 gap-2.5">
                    <span
                      aria-hidden="true"
                      className={
                        d.validity === 'valid' || d.validity === 'no_expiry'
                          ? 'bg-io-ok-tint text-io-ok rounded-io-pill mt-0.5 flex size-4 flex-none items-center justify-center text-[10px]'
                          : d.validity === 'lapses_during_validity'
                            ? 'bg-io-warn-tint text-io-warn rounded-io-pill mt-0.5 flex size-4 flex-none items-center justify-center text-[10px]'
                            : 'bg-io-bad-tint text-io-bad rounded-io-pill mt-0.5 flex size-4 flex-none items-center justify-center text-[10px]'
                      }
                    >
                      {d.validity === 'valid' || d.validity === 'no_expiry' ? '✓' : '!'}
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-io-ink text-[13px]">{d.title}</span>
                      <span className="text-io-ink-3 text-[12px]">
                        <span className="sr-only">{d.sentence}. </span>
                        {d.sub}
                      </span>
                    </span>
                  </span>
                  {d.fileId ? (
                    <a
                      href={`/api/files/${d.fileId}`}
                      className="text-io-accent io-focus rounded-io-tag text-[12.5px] font-medium hover:underline"
                    >
                      PDF
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-io-ink-3 m-0 text-[12.5px]">
              No company documents in the store yet.{' '}
              <Link
                href={'/settings/documents' as Route}
                className="text-io-accent io-focus rounded-io-tag underline underline-offset-2"
              >
                Upload
              </Link>
            </p>
          )}
        </section>
        {lapsing && editable ? (
          <section
            aria-label="Document decision"
            className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
          >
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              {lapsing.sentence}. Attach the renewal notice?
            </p>
            <div>
              <RenewalNoticeButton
                enquiryRef={v.enquiryRef}
                complianceDocumentId={lapsing.id}
                title={lapsing.title}
              />
            </div>
          </section>
        ) : null}
        {editable ? <TenderDocsCard enquiryRef={v.enquiryRef} documents={v.documents} /> : null}
      </div>
    </div>
  )
}
