import { ButtonLink } from '@indus/ops-ui/controls'
import { EmptyState } from '@indus/ops-ui/states'
import { Chip } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import type { PartsPage } from '../../data/parts'

/**
 * Board 162 · the parts table (S29-T01): Part (number, brand, description) · Asked 12 mo · Clients · Suppliers · Last
 * supplier price (amount, currency, supplier, date) · Last Indus price · Win % · Website. Figures are tabular.
 */
const GRID =
  'grid grid-cols-[minmax(0,2.4fr)_70px_60px_70px_minmax(0,1.5fr)_minmax(0,1.1fr)_56px_60px] items-center gap-3'
const money = (v: string) =>
  Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function PartsTable({
  page,
  nextHref,
  firstHref,
  empty,
  emptyState,
}: {
  page: PartsPage
  nextHref: string | null
  firstHref: string | null
  empty: { title: string; text: string }
  /** S35-T02: the unfiltered list's empty state (board 225); `empty` stays the filtered copy. */
  emptyState?: React.ReactNode
}) {
  if (!page.rows.length && emptyState) return emptyState
  if (!page.rows.length) return <EmptyState title={empty.title} text={empty.text} align="left" />
  return (
    <div className="flex flex-col gap-3">
      <div
        role="table"
        aria-label="Parts"
        className="bg-io-card border-io-line rounded-io-card overflow-hidden border"
      >
        <div
          role="row"
          className={`${GRID} border-io-line text-io-ink-3 border-b px-[18px] py-3.5 text-[10.5px] font-medium tracking-[0.1em] uppercase`}
        >
          <span role="columnheader">Part</span>
          <span role="columnheader" className="text-right">
            Asked 12 mo
          </span>
          <span role="columnheader" className="text-right">
            Clients
          </span>
          <span role="columnheader" className="text-right">
            Suppliers
          </span>
          <span role="columnheader">Last supplier price</span>
          <span role="columnheader">Last Indus price</span>
          <span role="columnheader" className="text-right">
            Win %
          </span>
          <span role="columnheader">Website</span>
        </div>
        {page.rows.map((r) => (
          <div
            role="row"
            key={r.id}
            className={`${GRID} border-io-line border-b px-[18px] py-3 text-[13px] last:border-b-0`}
          >
            <span role="cell" className="min-w-0">
              <Link
                href={`/parts/${r.id}` as Route}
                className="io-focus text-io-ink font-medium hover:underline"
              >
                {r.partNo}
              </Link>
              {r.brand ? <span className="text-io-ink-3"> · {r.brand}</span> : null}
              {r.firstAsk ? (
                <span className="ml-2">
                  <Chip tone="acc" label="First ask" />
                </span>
              ) : null}
              {r.description ? (
                <span className="text-io-ink-3 block truncate text-[12px]">{r.description}</span>
              ) : null}
            </span>
            <span role="cell" className="text-right">
              {r.asked12m}
            </span>
            <span role="cell" className="text-right">
              {r.clients12m}
            </span>
            <span role="cell" className="text-right">
              {r.suppliersQuoted}
            </span>
            <span role="cell" className="min-w-0">
              {r.lastSupplier ? (
                <>
                  {r.lastSupplier.currency} {money(r.lastSupplier.price)}
                  <span className="text-io-ink-3 block text-[12px]">
                    {[r.lastSupplier.supplier, r.lastSupplier.on].filter(Boolean).join(' · ')}
                  </span>
                </>
              ) : (
                <span className="text-io-ink-3">—</span>
              )}
            </span>
            <span role="cell" className="min-w-0">
              {r.lastIndus ? (
                <>
                  {r.lastIndus.currency} {money(r.lastIndus.price)}
                  <span className="text-io-ink-3 block text-[12px]">{r.lastIndus.on}</span>
                </>
              ) : (
                <span className="text-io-ink-3">—</span>
              )}
            </span>
            <span role="cell" className="text-right">
              {r.winRatePct ? `${r.winRatePct}%` : '—'}
            </span>
            <span role="cell">
              {r.onWebsite && r.websiteUrl ? (
                <a
                  href={r.websiteUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${r.partNo} on the website`}
                  className="text-io-accent io-focus"
                >
                  ↗
                </a>
              ) : (
                <span className="text-io-ink-3">—</span>
              )}
            </span>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
        {firstHref ? <ButtonLink href={firstHref as Route}>First page</ButtonLink> : null}
        {nextHref ? <ButtonLink href={nextHref as Route}>Next 50</ButtonLink> : null}
      </div>
    </div>
  )
}
