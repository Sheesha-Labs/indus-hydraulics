import { Choices } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { EmptyState } from '@indus/ops-ui/states'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import { T1Index } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import Link from 'next/link'
import ExportButton from '../../../components/quotation/list/ExportButton'
import {
  listQuotations,
  quotationListParams,
  QUOTATION_VIEWS,
  type QuotationRow,
  type QuotationView,
} from '../../../data/quotations'
import { requireOpsUser } from '../../../lib/access'
import { signInFor } from '../../../lib/page-access'
import ListEmpty from '../../../components/states/ListEmpty'

const LABEL: Record<QuotationView, string> = {
  awaiting: 'Awaiting decision',
  drafts: 'Drafts',
  won: 'Won',
  lost: 'Lost',
  superseded: 'Superseded',
}
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const usd = (n: number) => `USD ${n.toLocaleString('en-US')}`

/**
 * Board 160 · Quotations (T1, S23-T04): every quotation by decision, newest first, a keyset page of 50; the summary
 * is the awaiting pipeline in USD at stored rates and weighted by probability (logged, else the client status's
 * default, marked). Imported quotations never count in Awaiting or the total. Export is the one action (secondary);
 * a row opens the quotation on its enquiry.
 */
export default async function QuotationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireOpsUser().catch(signInFor('/quotations'))
  const sp = await searchParams
  const p = quotationListParams.parse({
    view: one(sp.view),
    imported: one(sp.imported),
    cursor: one(sp.cursor),
  })
  const list = await listQuotations(p)
  const href = (v: QuotationView, o: { imported?: boolean; cursor?: string } = {}) => {
    const q = new URLSearchParams()
    if (v !== 'awaiting') q.set('view', v)
    if (o.imported ?? !!p.imported) q.set('imported', '1')
    if (o.cursor) q.set('cursor', o.cursor)
    const s = q.toString()
    return s ? `/quotations?${s}` : '/quotations'
  }
  const columns: Column<QuotationRow>[] = [
    { key: 'number', label: 'Quotation', type: 'ref', value: (r) => r.number, href: (r) => r.href },
    { key: 'client', label: 'Client', type: 'text', value: (r) => r.client },
    {
      key: 'enquiry',
      label: 'Enquiry',
      type: 'text',
      value: (r) => (
        <Link
          href={`/enquiries/${r.enquiryRef}` as Route}
          className="io-focus rounded-io-tag hover:underline"
        >
          {r.enquiryRef}
        </Link>
      ),
    },
    { key: 'value', label: 'Value', type: 'num', value: (r) => r.value },
    {
      key: 'sent',
      label: 'Sent',
      type: 'text',
      value: (r) => <span className="tabular-nums">{r.sent}</span>,
    },
    {
      key: 'clientStatus',
      label: 'Client status',
      type: 'text',
      value: (r) =>
        r.clientStatus ? (
          <Chip tone="acc" label={r.clientStatus} />
        ) : (
          <span className="text-io-ink-3">—</span>
        ),
    },
    {
      key: 'next',
      label: 'Next touch',
      type: 'text',
      value: (r) => <span className="tabular-nums">{r.nextTouch}</span>,
    },
    {
      key: 'probability',
      label: 'Probability',
      type: 'num',
      value: (r) =>
        r.probability === null ? (
          '—'
        ) : (
          <span className="tabular-nums">
            {r.probability}%
            {r.probabilitySource !== 'logged' ? (
              <span className="text-io-ink-3 ml-1 text-[11px]">default</span>
            ) : null}
          </span>
        ),
    },
  ]
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Selling"
          title="Quotations"
          actions={<ExportButton view={p.view} imported={!!p.imported} />}
          filters={
            <span className="flex flex-wrap items-center gap-3">
              <Choices
                aria-label="Decision"
                value={p.view}
                options={QUOTATION_VIEWS.map((v) => ({
                  value: v,
                  label: LABEL[v],
                  count: list.counts[v],
                }))}
                hrefFor={(v) => href(v)}
              />
              <Link
                href={href(p.view, { imported: !p.imported }) as Route}
                aria-label={
                  p.imported
                    ? 'Imported only: show Operations quotations'
                    : 'Show imported quotations'
                }
                className="io-focus rounded-io-pill"
              >
                <Chip
                  tone={p.imported ? 'navy' : 'n'}
                  label={p.imported ? 'Imported · on' : 'Imported'}
                />
              </Link>
            </span>
          }
        />
      }
    >
      <div data-built="quotations" className="flex flex-col gap-3">
        {!p.imported ? (
          <p className="m-0 text-[13px]">
            Awaiting decision{' '}
            <span className="font-medium tabular-nums">{usd(list.summary.totalUsd)}</span> ·
            weighted{' '}
            <span className="font-medium tabular-nums">{usd(list.summary.weightedUsd)}</span>
            {list.summary.missingRates.length ? (
              <span className="text-io-ink-2">
                {' '}
                · no stored rate for {list.summary.missingRates.join(', ')}
              </span>
            ) : null}
          </p>
        ) : null}
        {list.rows.length ? (
          <DataTable
            caption="Quotations"
            gridClass="grid-cols-[150px_minmax(0,1.4fr)_130px_130px_90px_150px_100px_110px]"
            columns={columns}
            rows={list.rows}
            rowKey={(r) => r.id}
          />
        ) : Object.values(list.counts).every((n) => !n) ? (
          <ListEmpty k="quotations" />
        ) : (
          <EmptyState
            title={`No quotations in ${LABEL[p.view]}${p.imported ? ' (imported)' : ''}`}
            text="A quotation is built from Pricing on its enquiry and sent from the Quotation tab."
            align="left"
          />
        )}
        <div className="flex gap-3 text-[12.5px]">
          {p.cursor ? (
            <Link href={href(p.view) as Route} className="text-io-accent io-focus rounded-io-tag">
              First page
            </Link>
          ) : null}
          {list.nextCursor ? (
            <Link
              href={href(p.view, { cursor: list.nextCursor }) as Route}
              className="text-io-accent io-focus rounded-io-tag"
            >
              Next 50
            </Link>
          ) : null}
        </div>
      </div>
    </T1Index>
  )
}
