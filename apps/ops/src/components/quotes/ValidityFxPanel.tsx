import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { Route } from 'next'
import Link from 'next/link'
import type { ValidityFxView, ValidityRow } from '../../data/quotes-validity'
import EnterRateForm from './EnterRateForm'

/**
 * Board 146 · Validity and FX (S15-T02). Every captured quote's FX lock and its validity against the client's
 * decision date; the Central Bank rate date and the fetch time are shown apart (C32). The board's right card is
 * #23 "Ask suppliers to hold prices" (S23); until then the quotes that fall short are listed without a button.
 */
function coverageChip(r: ValidityRow) {
  switch (r.coverage.kind) {
    case 'covers':
      return <Chip tone="ok" label="Covers" />
    case 'early':
      return <Chip tone="bad" label={r.coverage.label} />
    case 'short':
      return <Chip tone="warn" label={r.coverage.label} />
    default:
      return <Chip tone="n" label="No date" />
  }
}

export default function ValidityFxPanel({
  view,
  isOwner,
  today,
}: {
  view: ValidityFxView
  isOwner: boolean
  today: string
}) {
  const columns: Column<ValidityRow>[] = [
    {
      key: 'quote',
      label: 'Quote',
      type: 'text',
      value: (r) => `${r.supplier} · ${r.supplierRef}`,
      href: (r) => `/enquiries/${view.enquiryRef}/compare/quotes/${r.quoteId}`,
    },
    { key: 'ccy', label: 'Ccy', type: 'text', value: (r) => r.currency ?? '—' },
    {
      key: 'fx',
      label: 'FX locked',
      type: 'muted',
      value: (r) => (r.fxStale ? `${r.fxLocked} · stale` : r.fxLocked),
    },
    { key: 'valid', label: 'Valid to', type: 'text', value: (r) => r.validTo ?? '—' },
    {
      key: 'vs',
      label: view.decisionDate ? `vs decision ${view.decisionDate}` : 'vs decision',
      type: 'text',
      value: coverageChip,
    },
  ]
  const needsRate = view.rows.some(
    (r) => r.fxStale || (r.currency && r.currency !== 'AED' && r.fxLocked === '—')
  )
  return (
    <div data-built="quote-validity" className="flex min-h-0 flex-1 flex-col">
      <header className="border-io-line bg-io-card border-b px-7 py-3.5">
        <nav aria-label="Breadcrumb" className="text-io-ink-3 text-[11.5px]">
          <Link
            href={`/enquiries/${view.enquiryRef}/compare` as Route}
            className="hover:text-io-ink io-focus"
          >
            {view.enquiryRef} / Compare
          </Link>
        </nav>
        <h1 className="text-io-ink m-0 text-[18px] font-medium">Validity and FX</h1>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_440px] items-start gap-5 overflow-auto px-7 py-5">
        <Card eyebrow="Captured quotes">
          <DataTable
            caption="Captured quotes"
            gridClass="grid-cols-[minmax(0,1.6fr)_56px_minmax(0,1fr)_76px_minmax(0,1.1fr)]"
            columns={columns}
            rows={view.rows}
            rowKey={(r) => r.quoteId}
            empty={
              <p className="text-io-ink-3 px-4 py-6 text-[13px]">
                No supplier quotes captured yet.
              </p>
            }
          />
          <p className="text-io-ink-3 m-0 text-[12px] leading-[1.5]">
            FX locks at capture. Source: Central Bank of the UAE daily rate
            {view.rateDate ? `, rate date ${view.rateDate}` : ''}
            {view.fetchedAt ? `, fetched ${view.fetchedAt}` : ', not fetched yet'}. Client decision
            date from the enquiry.
          </p>
        </Card>
        <div className="flex flex-col gap-4">
          {view.shortfalls.length ? (
            <Card eyebrow="Falls short of the decision date">
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
                {view.shortfalls.map((r) => (
                  <li key={r.quoteId} className="text-io-ink flex justify-between gap-3">
                    <span>{`${r.supplier} · ${r.supplierRef}`}</span>
                    <span className="text-io-ink-3">
                      {'label' in r.coverage ? r.coverage.label : ''}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-io-ink-3 m-0 text-[12px]">
                Ask to hold prices arrives with price holds.
              </p>
            </Card>
          ) : null}
          {isOwner && needsRate ? (
            <Card
              eyebrow="Enter a rate"
              text="A quote waits for a Central Bank rate the fetch did not store."
            >
              <EnterRateForm enquiryRef={view.enquiryRef} today={today} />
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}
