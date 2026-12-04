import type { Route } from 'next'
import { notFound } from 'next/navigation'
import { ButtonLink } from '@indus/ops-ui/controls'
import DeviationStatus from '../../../../../components/deviations/DeviationStatus'
import { getDeviations } from '../../../../../data/deviations'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'
import ListEmpty from '../../../../../components/states/ListEmpty'

/**
 * Board 150 · Deviations (S16-T04, T2 body): what suppliers offer against what the client asked, once per line, with
 * the person's decision; the accepted ones as the quotation prints them; the ones waiting on the client's answer.
 */
const CARD = 'bg-io-card border-io-line rounded-io-card flex flex-col gap-2.5 border px-[18px] py-4'
const EYEBROW = 'text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase'
const ROW =
  'border-io-line-2 grid grid-cols-[60px_120px_minmax(0,1fr)_minmax(0,1fr)_170px] items-center gap-2.5 border-b px-3.5 py-[9px] text-[12.5px]'

export default async function EnquiriesRefDeviationsPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/deviations`))
  routeParam(enquiryRef, ref)
  const d = await getDeviations(ref)
  if (!d) notFound()
  const canDecide = user.role === 'owner' || user.role === 'helper'
  return (
    <div data-built="deviations" className="grid grid-cols-[minmax(0,1fr)_400px] items-start gap-5">
      <div className="flex flex-col gap-2.5">
        <div
          role="table"
          aria-label="Deviations"
          className="bg-io-card border-io-line rounded-io-card overflow-hidden border"
        >
          <div
            role="row"
            className={`${ROW} bg-io-paper text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase`}
          >
            <span role="columnheader">Line</span>
            <span role="columnheader">Field</span>
            <span role="columnheader">Asked</span>
            <span role="columnheader">Offered</span>
            <span role="columnheader">Status</span>
          </div>
          {d.rows.length ? (
            d.rows.map((r) => (
              <div key={r.id} role="row" className={ROW}>
                <span role="cell" className="text-io-ink-3">
                  #{r.no}
                </span>
                <span role="cell" className="text-io-ink">
                  {r.field}
                </span>
                <span role="cell" className="text-io-ink">
                  {r.asked}
                </span>
                <span role="cell" className="text-io-ink">
                  {r.offered}
                </span>
                <span role="cell">
                  <DeviationStatus
                    enquiryRef={ref}
                    id={r.id}
                    no={r.no}
                    label={r.statusLabel}
                    tone={r.tone}
                    canDecide={canDecide}
                  />
                </span>
              </div>
            ))
          ) : (
            // S37-T03: a table's children are rows (axe aria-required-children), so the empty state sits in one.
            <div role="row">
              <div role="cell">
                <ListEmpty k="enquiry_deviations" vars={{ ref }} bare />
              </div>
            </div>
          )}
        </div>
        <span className="text-io-ink-3 text-[12px] leading-[1.45]">
          Captured once from supplier quotes and kept on the line, not on the supplier.
        </span>
      </div>
      <div className="flex flex-col gap-4">
        <section aria-label="Prints as" className={CARD}>
          <span className={EYEBROW}>Prints as · {d.printsOn}</span>
          <div className="bg-io-paper border-io-line rounded-io-ctl border px-3.5 py-3 text-[12px] leading-[1.5]">
            <span className="text-io-ink font-medium">Deviations</span>
            {d.prints.length ? (
              d.prints.map((p) => (
                <p key={p} className="text-io-ink-2 m-0">
                  {p}
                </p>
              ))
            ) : (
              <p className="text-io-ink-3 m-0">None accepted yet.</p>
            )}
          </div>
        </section>
        {d.ask.count ? (
          <section aria-label={`Ask client · ${d.ask.count}`} className={CARD}>
            <span className={EYEBROW}>Ask client · {d.ask.count}</span>
            <span className="text-io-ink-2 text-[12px] leading-[1.45]">
              One question drafted for line{d.ask.lines.length === 1 ? '' : 's'}{' '}
              {d.ask.lines.join(' and ')} in the client’s thread. The lines can be quoted meanwhile
              with the deviation listed.
            </span>
            <ButtonLink
              href={d.ask.reviewHref as Route}
              variant="secondary"
              size="sm"
              className="self-start"
            >
              Review draft
            </ButtonLink>
          </section>
        ) : null}
      </div>
    </div>
  )
}
