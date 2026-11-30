import type { EquivalencePreview } from '@indus/ops-core'
import type { Route } from 'next'
import Link from 'next/link'

/**
 * Board 125 · the equivalents question in Review (S13-T06): beside the one ProposalCard, the line in the client's
 * wording with its source, the variants supplier research found that are NOT equivalents (each with the page that
 * shows why), the exact part where it was found, and possible equivalents ("shown as alternatives, never as the
 * named part"). Read-only: the decision is the card's.
 */
export default function DecideEquivalentPanel({ e }: { e: EquivalencePreview }) {
  return (
    <div data-built="decide-equivalent" className="flex flex-col gap-4">
      <section
        aria-labelledby="eq-line"
        className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
      >
        <span id="eq-line" className="io-eyebrow">
          Line {e.lineNo} · client’s wording
        </span>
        <blockquote className="rounded-io-control border-io-line bg-io-paper text-io-ink m-0 border px-3.5 py-3 text-[13px]">
          “{e.wording}”
        </blockquote>
        <p className="text-io-ink-2 m-0 text-[12.5px]">
          The RFQ does not say “or equivalent”, and it does not say “no alternatives”.
        </p>
        {e.sourceHref ? (
          <Link
            href={e.sourceHref as Route}
            className="text-io-accent hover:text-io-accent-hover io-focus text-[12.5px]"
          >
            {e.sourceLabel ?? 'Source'} ↗
          </Link>
        ) : null}
      </section>

      <section
        aria-labelledby="eq-variants"
        className="rounded-io-card border-io-line bg-io-card flex flex-col border px-[18px] py-4"
      >
        <div className="flex items-center justify-between gap-2 pb-2">
          <span id="eq-variants" className="io-eyebrow">
            Variants that are not equivalents
          </span>
          <span className="text-io-ink-3 text-[12px]">
            Found while researching · kept off any RFQ
          </span>
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {e.variants.map((v) => (
            <li
              key={v.partNo}
              className="border-io-line flex items-start justify-between gap-3 border-t py-3"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  aria-hidden
                  className="bg-io-bad-tint text-io-bad mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px]"
                >
                  ×
                </span>
                <div className="flex min-w-0 flex-col">
                  <span className="text-io-ink text-[13px]">
                    <span className="sr-only">Not equivalent: </span>
                    {v.partNo}
                  </span>
                  <span className="text-io-ink-2 text-[12.5px]">{v.reason}</span>
                </div>
              </div>
              {v.url ? (
                <a
                  href={v.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-io-accent hover:text-io-accent-hover io-focus shrink-0 text-[12.5px]"
                >
                  {v.label ?? 'Page'}
                </a>
              ) : null}
            </li>
          ))}
          {e.exact ? (
            <li className="border-io-line flex items-start justify-between gap-3 border-t py-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  aria-hidden
                  className="bg-io-ok-tint text-io-ok mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px]"
                >
                  ✓
                </span>
                <div className="flex min-w-0 flex-col">
                  <span className="text-io-ink text-[13px]">
                    <span className="sr-only">Exact part: </span>
                    {e.exact.text}
                  </span>
                  <span className="text-io-ink-2 text-[12.5px]">Exact part · {e.exact.where}</span>
                </div>
              </div>
              {e.exact.url ? (
                <a
                  href={e.exact.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-io-accent hover:text-io-accent-hover io-focus shrink-0 text-[12.5px]"
                >
                  Pages
                </a>
              ) : null}
            </li>
          ) : null}
          {!e.variants.length && !e.exact ? (
            <li className="text-io-ink-3 border-io-line border-t py-3 text-[12.5px]">
              Research found no look-alike parts.
            </li>
          ) : null}
        </ul>
      </section>

      <section
        aria-labelledby="eq-possible"
        className="rounded-io-card border-io-line bg-io-card flex flex-col border px-[18px] py-4"
      >
        <span id="eq-possible" className="io-eyebrow pb-2">
          Possible equivalents found
        </span>
        <ul className="m-0 flex list-none flex-col p-0">
          {e.possible.map((p) => (
            <li
              key={p.text}
              className="border-io-line flex items-start justify-between gap-3 border-t py-3"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  aria-hidden
                  className="bg-io-fill text-io-ink-3 mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px]"
                >
                  –
                </span>
                <div className="flex min-w-0 flex-col">
                  <span className="text-io-ink text-[13px]">{p.text}</span>
                  <span className="text-io-ink-2 text-[12.5px]">{p.where}</span>
                </div>
              </div>
              {p.url ? (
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-io-accent hover:text-io-accent-hover io-focus shrink-0 text-[12.5px]"
                >
                  Datasheets
                </a>
              ) : null}
            </li>
          ))}
          {!e.possible.length ? (
            <li className="text-io-ink-3 border-io-line border-t py-3 text-[12.5px]">
              None found yet.
            </li>
          ) : null}
        </ul>
        <p className="text-io-ink-2 m-0 pt-2 text-[12.5px]">
          Shown as alternatives on the RFQ and on the quotation, never as the named part.
        </p>
      </section>
    </div>
  )
}
