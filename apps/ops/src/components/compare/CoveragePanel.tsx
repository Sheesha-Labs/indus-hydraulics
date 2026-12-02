import type { Route } from 'next'
import Link from 'next/link'
import { ButtonLink } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import type { CoverageView } from '../../data/compare'
import AcceptMarket from './AcceptMarket'

/**
 * Board 151 · Coverage and confidence (S16-T03), beside the grid: coverage of the lines (2+ quotes · 1 · none),
 * lines with one quote (price confidence low), lines past reply-by with no quote, and lines where every quote is
 * above the landed cost when we last won the part. Ask known suppliers (S12), Find suppliers (S13), Ask for a
 * better price (S16-T06) and Accept (market moved).
 */
const CARD = 'bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border px-[18px] py-4'
const EYEBROW = 'text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase'

function Item({
  mark,
  text,
  sub,
  link,
}: {
  mark: 'warn' | 'bad'
  text: string
  sub: string
  link?: { href: string; label: string }
}) {
  return (
    <li className="border-io-line-2 flex gap-2.5 border-b pb-3 last:border-0 last:pb-0">
      <span
        aria-hidden
        className={
          mark === 'bad'
            ? 'bg-io-bad-tint text-io-bad rounded-io-pill grid size-4 flex-none place-items-center text-[10px]'
            : 'bg-io-warn-tint text-io-warn rounded-io-pill grid size-4 flex-none place-items-center text-[10px]'
        }
      >
        {mark === 'bad' ? '×' : '!'}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-[12.5px]">
        <span className="text-io-ink">{text}</span>
        <span className="text-io-ink-2">{sub}</span>
      </span>
      {link ? (
        <Link
          href={link.href as Route}
          className="text-io-accent hover:text-io-accent-hover io-focus text-[12px]"
        >
          {link.label}
        </Link>
      ) : null}
    </li>
  )
}

export default function CoveragePanel({
  c,
  enquiryRef,
  canAct,
}: {
  c: CoverageView
  enquiryRef: string
  canAct: boolean
}) {
  const base = `/enquiries/${enquiryRef}`
  const open = c.marketMoved.filter((m) => !m.accepted)
  return (
    <div data-part="coverage" className="flex flex-col gap-4">
      <section aria-label="Coverage" className={CARD}>
        <div className="flex items-baseline justify-between gap-2">
          <span className={EYEBROW}>Coverage · {c.lines} lines</span>
          <span className="text-io-ink-2 text-[12px]">{c.twoPlus} with 2+ quotes</span>
        </div>
        <svg
          role="img"
          aria-label={`${c.bar.ok}% with two or more quotes`}
          viewBox="0 0 100 4"
          preserveAspectRatio="none"
          className="h-2 w-full"
        >
          <rect x="0" y="0" width={c.bar.ok} height="4" className="fill-io-ok-solid" />
          <rect x={c.bar.ok} y="0" width={c.bar.warn} height="4" className="fill-io-warn-solid" />
          <rect
            x={c.bar.ok + c.bar.warn}
            y="0"
            width={c.bar.bad}
            height="4"
            className="fill-io-bad-solid"
          />
        </svg>
        <span className="text-io-ink-2 text-[12px]">
          2+ quotes {c.twoPlus} · 1 quote {c.one} · none {c.none}
        </span>
      </section>
      {c.lowConfidence.length ? (
        <section aria-label="Price confidence low" className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <span className={EYEBROW}>Price confidence low</span>
            <Chip tone="warn" label="1 quote" />
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {c.lowConfidence.map((x) => (
              <Item key={x.lineId} mark="warn" text={x.text} sub={x.sub} />
            ))}
          </ul>
          {canAct ? (
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={`${base}/suppliers` as Route} variant="primary" size="sm">
                Ask known suppliers
              </ButtonLink>
              <ButtonLink href={`${base}/suppliers?gap=all` as Route} variant="secondary" size="sm">
                Find suppliers
              </ButtonLink>
            </div>
          ) : null}
        </section>
      ) : null}
      {c.pastReplyBy.length ? (
        <section aria-label="No quote, reply-by passed" className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <span className={EYEBROW}>No quote, reply-by passed</span>
            <Chip
              tone="bad"
              label={`${c.pastReplyBy.length} line${c.pastReplyBy.length === 1 ? '' : 's'}`}
            />
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {c.pastReplyBy.map((x) => (
              <Item
                key={x.lineId}
                mark="bad"
                text={x.text}
                sub={x.sub}
                link={{ href: `${base}/rfqs`, label: 'Tracker' }}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {c.marketMoved.length ? (
        <section aria-label="Market moved?" className={CARD}>
          <div className="flex items-baseline justify-between gap-2">
            <span className={EYEBROW}>Market moved?</span>
            <span className="text-io-ink-2 text-[12px]">From price history</span>
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {c.marketMoved.map((x) => (
              <Item
                key={x.lineId}
                mark="warn"
                text={x.text}
                sub={x.accepted ? `${x.sub} · accepted` : x.sub}
              />
            ))}
          </ul>
          {open.length && canAct ? (
            <>
              <p className="text-io-ink-2 m-0 text-[12.5px]">
                All quotes are above the last won price. Quote at the new level, or ask suppliers
                for a better price?
              </p>
              <AcceptMarket enquiryRef={enquiryRef} lineIds={open.map((m) => m.lineId)} />
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
