import type { Route } from 'next'
import Link from 'next/link'
import { cn } from '@indus/ops-ui/lib/cn'
import { Chip } from '@indus/ops-ui/status'
import type { PricingLineFull, PricingLineSell } from '../../data/pricing'
import LineMarginCell from './LineMarginCell'

/**
 * Board 154's table. The margin view (Owner, or a Helper who may see margins): # · LINE · SOURCE · LANDED · MARGIN
 * (suggested dashed beside it) · UNIT SELL · TOTAL · LAST TO CLIENT · Why?; a line below the floor is washed. The
 * sell view (a Helper without margins) has no landed, margin, source or last price: it gets a type without them.
 */
const CELL = 'border-io-line-2 border-b px-3 py-[9px] text-[12.5px] leading-[1.4] align-top'
const HEAD =
  'bg-io-paper text-io-ink-3 border-io-line-2 border-b px-3 py-[9px] text-[10.5px] font-medium tracking-[0.1em] uppercase'

function lineText(l: PricingLineSell, source?: string | null) {
  return (
    <>
      <span className="text-io-ink">{l.description}</span>
      {l.clientPartNo ? <span className="text-io-ink-3"> · {l.clientPartNo}</span> : null}
      {source ? <span className="text-io-ink-3"> · {source}</span> : null}
      {l.statusText ? (
        <span className="text-io-ink-3 block text-[11.5px]">{l.statusText}</span>
      ) : null}
    </>
  )
}

export function PricingTableFull({
  enquiryRef,
  version,
  currency,
  lines,
  editable,
}: {
  enquiryRef: string
  version: number
  currency: string
  lines: PricingLineFull[]
  editable: boolean
}) {
  return (
    <div className="bg-io-card rounded-io-card border-io-line overflow-x-auto border">
      <table className="w-full border-collapse" aria-label="Pricing by line">
        <thead>
          <tr>
            <th scope="col" className={cn(HEAD, 'w-10 text-left')}>
              #
            </th>
            <th scope="col" className={cn(HEAD, 'text-left')}>
              Line · source
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Landed {currency === 'AED' ? '' : `(${currency})`}
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Margin
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Unit sell
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Total
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Last to client
            </th>
            <th scope="col" className={cn(HEAD, 'w-14')}>
              <span className="sr-only">Why?</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr
              key={l.enquiryLineId}
              data-line={l.no}
              className={l.belowFloor ? 'bg-io-flag-row' : undefined}
            >
              <td className={cn(CELL, 'text-io-ink-3 tabular-nums')}>{l.no}</td>
              <td className={CELL}>
                {lineText(l, l.source)}
                <span className="mt-1 flex flex-wrap gap-1">
                  {l.belowFloor ? <Chip tone="bad" label="Below floor" /> : null}
                  {l.floorException ? (
                    <Chip tone="warn" label={`Floor exception · ${l.floorException}`} />
                  ) : null}
                  {l.rounded ? <Chip tone="n" label={l.rounded} /> : null}
                </span>
              </td>
              <td className={cn(CELL, 'text-right tabular-nums')}>
                {l.status === 'priced' ? (currency === 'AED' ? l.landedAed : l.landedQuote) : '—'}
              </td>
              <td className={cn(CELL, 'text-right')}>
                {l.status === 'priced' ? (
                  <LineMarginCell
                    enquiryRef={enquiryRef}
                    version={version}
                    enquiryLineId={l.enquiryLineId}
                    lineNo={l.no}
                    value={l.marginInput}
                    suggested={l.suggestedPct}
                    belowFloor={l.belowFloor}
                    editable={editable}
                  />
                ) : (
                  '—'
                )}
              </td>
              <td className={cn(CELL, 'text-right tabular-nums')}>{l.unitSell ?? '—'}</td>
              <td className={cn(CELL, 'text-right tabular-nums')}>{l.amount ?? '—'}</td>
              <td
                className={cn(
                  CELL,
                  'text-right tabular-nums',
                  l.last?.tone === 'warn' ? 'text-io-warn' : 'text-io-ink-2'
                )}
              >
                {l.last?.text ?? '—'}
              </td>
              <td className={cn(CELL, 'text-right')}>
                {l.status === 'priced' ? (
                  <Link
                    href={l.why as Route}
                    scroll={false}
                    className="io-focus text-io-accent text-[12px]"
                  >
                    Why?<span className="sr-only"> line {l.no}</span>
                  </Link>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function PricingTableSell({ lines }: { lines: PricingLineSell[] }) {
  return (
    <div className="bg-io-card rounded-io-card border-io-line overflow-x-auto border">
      <table className="w-full border-collapse" aria-label="Prices by line">
        <thead>
          <tr>
            <th scope="col" className={cn(HEAD, 'w-10 text-left')}>
              #
            </th>
            <th scope="col" className={cn(HEAD, 'text-left')}>
              Line
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Qty
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Unit sell
            </th>
            <th scope="col" className={cn(HEAD, 'text-right')}>
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.enquiryLineId} data-line={l.no}>
              <td className={cn(CELL, 'text-io-ink-3 tabular-nums')}>{l.no}</td>
              <td className={CELL}>{lineText(l)}</td>
              <td className={cn(CELL, 'text-right tabular-nums')}>{l.qty}</td>
              <td className={cn(CELL, 'text-right tabular-nums')}>{l.unitSell ?? '—'}</td>
              <td className={cn(CELL, 'text-right tabular-nums')}>{l.amount ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
