import { Tag } from '@indus/ops-ui/status'
import { cn } from '@indus/ops-ui/lib/cn'
import type { LandedBreakdownView } from '../../data/compare'
import { ComponentRowActions, HsCodeForm, RateCardForm } from './LandedForms'

/**
 * Board 149's body (S16-T03): each landed component with its amount and where it came from (data with its source,
 * a fallback labelled "Default %", or an override with who and why); the per-unit total; the fallback note with
 * the percentages from `landed.defaults`; the freight sharing sentence.
 */
export default function LandedBreakdown({
  b,
  enquiryRef,
  enquiryId,
  canEdit,
}: {
  b: LandedBreakdownView
  enquiryRef: string
  enquiryId: string
  canEdit: boolean
}) {
  return (
    <div data-part="landed-breakdown" className="flex flex-col gap-4">
      <div role="table" aria-label="Landed cost per unit" className="flex flex-col">
        {b.rows.map((r) => (
          <div
            key={r.kind}
            role="row"
            className="border-io-line-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.3fr)] gap-x-3 gap-y-1.5 border-b py-3 text-[12.5px]"
          >
            <span role="rowheader" className="text-io-ink">
              {r.label}
            </span>
            <span role="cell" className="text-io-ink text-right font-medium">
              {r.amount}
            </span>
            <span role="cell" className="text-io-ink-2 flex flex-wrap items-center gap-1.5">
              {r.tag ? <Tag kind="level">{r.tag}</Tag> : null}
              <span>{r.source}</span>
            </span>
            {canEdit && r.editable ? (
              <div role="cell" className="col-span-3 flex flex-col gap-2">
                <ComponentRowActions
                  enquiryRef={enquiryRef}
                  landedCostId={b.landedCostId}
                  kind={r.editable as 'freight'}
                  label={r.label}
                  overridden={r.basis === 'override'}
                />
                {r.kind === 'freight' && r.basis === 'default_pct' && b.needsRateCard ? (
                  <RateCardForm
                    enquiryRef={enquiryRef}
                    enquiryId={enquiryId}
                    destination={b.deliveryPoint ?? ''}
                    forwarders={b.forwarders}
                  />
                ) : null}
                {r.kind === 'duty' && r.basis === 'default_pct' ? (
                  <HsCodeForm enquiryRef={enquiryRef} enquiryLineId={b.enquiryLineId} />
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
        <div
          role="row"
          className="border-io-ink grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.3fr)] gap-x-3 border-t py-3 text-[13px]"
        >
          <span role="rowheader" className="text-io-ink font-medium">
            Landed per unit
          </span>
          <span role="cell" className="text-io-ink text-right font-medium">
            {b.total}
          </span>
          <span role="cell" />
        </div>
      </div>
      <section
        aria-label="Fallback when no data"
        className="bg-io-paper border-io-line rounded-io-card flex flex-col gap-2 border px-[18px] py-4"
      >
        <span className="text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase">
          Fallback when no data
        </span>
        <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.5]">{b.fallbackText}</p>
        {b.example ? (
          <div
            className={cn(
              'border-io-line-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.3fr)] gap-3 border-t pt-2.5 text-[12.5px]'
            )}
          >
            <span className="text-io-ink">{b.example.label}</span>
            <span className="text-io-ink-2">{b.example.value}</span>
            <span className="text-io-ink-2">{b.example.note}</span>
          </div>
        ) : null}
      </section>
      <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.5]">
        Freight is estimated per line from weight and mode, then shared across the lines on the same
        shipment when a scenario consolidates them.
      </p>
    </div>
  )
}
