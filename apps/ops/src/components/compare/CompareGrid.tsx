import type { Route } from 'next'
import Link from 'next/link'
import { cn } from '@indus/ops-ui/lib/cn'
import { Tooltip } from '@indus/ops-ui/overlay'
import { Chip } from '@indus/ops-ui/status'
import type { CompareView } from '../../data/compare'
import AcceptPick from './AcceptPick'
import CompareCell from './CompareCell'
import { TipAnchor } from '@indus/ops-ui/overlay'

/**
 * Board 148's grid: LINE · QTY | one column per supplier | ASSISTANT'S PICK · SPREAD · QUOTES. A table with
 * rows of cells; each quote cell opens the pick popover. Columns are literal classes per supplier count so
 * Tailwind sees them (1–8; more scroll sideways at the 8-column width).
 */
const COLS: Record<number, string> = {
  0: 'grid-cols-[minmax(0,1.25fr)_minmax(0,1.35fr)]',
  1: 'grid-cols-[minmax(0,1.25fr)_repeat(1,minmax(0,1fr))_minmax(0,1.35fr)]',
  2: 'grid-cols-[minmax(0,1.25fr)_repeat(2,minmax(0,1fr))_minmax(0,1.35fr)]',
  3: 'grid-cols-[minmax(0,1.25fr)_repeat(3,minmax(0,1fr))_minmax(0,1.35fr)]',
  4: 'grid-cols-[minmax(0,1.25fr)_repeat(4,minmax(0,1fr))_minmax(0,1.35fr)]',
  5: 'grid-cols-[minmax(0,1.25fr)_repeat(5,minmax(0,1fr))_minmax(0,1.35fr)] min-w-[1180px]',
  6: 'grid-cols-[minmax(0,1.25fr)_repeat(6,minmax(0,1fr))_minmax(0,1.35fr)] min-w-[1320px]',
  7: 'grid-cols-[minmax(0,1.25fr)_repeat(7,minmax(0,1fr))_minmax(0,1.35fr)] min-w-[1460px]',
  8: 'grid-cols-[minmax(0,1.25fr)_repeat(8,minmax(0,1fr))_minmax(0,1.35fr)] min-w-[1600px]',
}

const CELL = 'border-io-line-2 min-w-0 border-r border-b text-[12px] leading-[1.4]'
const HEAD = cn(
  CELL,
  'bg-io-paper text-io-ink-3 px-2.5 py-[9px] text-[10.5px] font-medium tracking-[0.1em] uppercase'
)

export default function CompareGrid({
  c,
  canPick,
  href,
}: {
  c: CompareView
  canPick: boolean
  /** The Compare URL with one search param changed (keeps ?view=). */
  href: (param: string, value: string) => string
}) {
  const n = Math.min(c.suppliers.length, 8)
  return (
    <div className="bg-io-card rounded-io-card border-io-line overflow-x-auto border">
      <div
        role="table"
        aria-label="Compare quotes by line"
        className={cn('border-io-line grid', COLS[n])}
      >
        <div role="row" className="contents">
          <div role="columnheader" className={HEAD}>
            Line · qty
          </div>
          {c.suppliers.slice(0, 8).map((s) => (
            <div key={s.id} role="columnheader" className={HEAD}>
              <Tooltip content={s.tip}>
                <button type="button" className="io-focus text-left uppercase">
                  {s.header}
                </button>
              </Tooltip>
            </div>
          ))}
          <div role="columnheader" className={HEAD}>
            Assistant’s pick · spread · quotes
          </div>
        </div>
        {c.rows.map((r) => (
          <div key={r.lineId} role="row" className="contents" data-line={r.no}>
            <div role="rowheader" className={cn(CELL, 'px-2.5 py-[9px]')}>
              <span className="text-io-ink font-medium">
                #{r.no} {r.description}
              </span>
              <br />
              <span className="text-io-ink-3">Qty {r.qty}</span>
            </div>
            {r.cells.slice(0, 8).map((cell) =>
              cell.kind === 'word' ? (
                <div
                  key={cell.supplierId}
                  role="cell"
                  className={cn(CELL, 'bg-io-cell-muted text-io-ink-3 px-2.5 py-[9px]')}
                >
                  {cell.text}
                </div>
              ) : (
                <div key={cell.supplierId} role="cell" className={cn(CELL, 'p-0')}>
                  <CompareCell
                    enquiryRef={c.ref}
                    lineId={r.lineId}
                    cell={cell}
                    canPick={canPick}
                    landedHref={href('landed', cell.quoteLineId)}
                    askHref={canPick ? href('ask', cell.quoteId) : null}
                  />
                </div>
              )
            )}
            <div role="cell" className={cn(CELL, 'px-2.5 py-[9px]')}>
              {r.pick.supplier ? (
                <>
                  {r.pick.prefix}
                  <span className="text-io-ink font-medium">{r.pick.supplier}</span>
                  {r.pick.reason ? ` · ${r.pick.reason}` : ''}
                </>
              ) : (
                <span className="text-io-ink-3">{r.pick.reason || 'No quote yet'}</span>
              )}
              <br />
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {r.pick.oneQuote ? (
                  <Chip tone="warn" label="1 quote" />
                ) : r.pick.spread ? (
                  <span className="text-io-ink-3">{r.pick.spread}</span>
                ) : null}
                {r.pick.supplier ? (
                  <TipAnchor tipKey="why_link">
                    <Link
                      href={href('why', r.lineId) as Route}
                      scroll={false}
                      className="text-io-accent hover:text-io-accent-hover io-focus text-[11.5px]"
                    >
                      Why?
                    </Link>
                  </TipAnchor>
                ) : null}
                {canPick && r.pick.accept ? (
                  <AcceptPick
                    enquiryRef={c.ref}
                    lineId={r.lineId}
                    quoteLineId={r.pick.accept.quoteLineId}
                    lineNo={r.no}
                  />
                ) : null}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
