import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { ValidityView } from '../../../server/quotation/validity'
import HoldOutcomeForm from './HoldOutcomeForm'
import ValidityGantt from './ValidityGantt'
import ValidityOptions from './ValidityOptions'

/**
 * Board 65 · Price expiry warning (S23-T05, Quotation tab): the banner when supplier prices lapse before ours, the
 * validity Gantt, the options before sending, the watch list after sending, and the FX drift since the quotes were
 * logged against the reprice tolerance. Internal: supplier names appear here, never on the client document.
 */
export default function ValidityPanel({
  v,
  isOwner,
  today,
}: {
  v: ValidityView
  isOwner: boolean
  today: string
}) {
  const draft = v.status === 'draft' || v.status === 'awaiting_approval'
  const resolved = v.riskNoted || v.validityMode === 'per_line'
  if (!v.gap.short.length && !v.drift.length) return null
  return (
    <Card eyebrow={draft ? 'Validity and FX' : 'Watching after send'}>
      <div data-built="validity-panel" className="flex flex-col gap-3">
        {v.sentence ? (
          <output className="bg-io-warn-tint rounded-io-ctl block px-3 py-2 text-[12.5px] leading-[1.5]">
            {v.sentence}
            {resolved ? (v.riskNoted ? ' Risk noted.' : ' Validity printed per line.') : null}
          </output>
        ) : null}
        {v.gap.rows.some((r) => r.validUntil) ? (
          <ValidityGantt rows={v.gap.rows} from={today} ourUntil={v.gap.ourUntil} sentOn={null} />
        ) : null}
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
          {v.gap.rows.map((r) => (
            <li
              key={r.supplierQuoteId}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span className="min-w-0">
                {r.supplier}
                {r.ref ? ` · ${r.ref}` : ''}
                <span className="text-io-ink-3">
                  {' '}
                  · line{r.lineNos.length === 1 ? '' : 's'} {r.lineNos.join(', ')}
                </span>
              </span>
              <Chip
                tone={
                  r.status === 'ok' || r.status === 'extended'
                    ? 'ok'
                    : r.status === 'asked'
                      ? 'acc'
                      : r.gapDays
                        ? 'warn'
                        : 'n'
                }
                label={r.label}
              />
              {r.status === 'asked' ? (
                <HoldOutcomeForm
                  enquiryRef={v.enquiryRef}
                  supplierQuoteId={r.supplierQuoteId}
                  supplier={r.supplier}
                />
              ) : null}
            </li>
          ))}
        </ul>
        {v.gap.short.length && draft && !resolved && v.gap.earliest ? (
          <ValidityOptions
            enquiryRef={v.enquiryRef}
            quotationId={v.quotationId}
            version={v.version}
            ourUntil={v.gap.ourUntil}
            earliest={v.gap.earliest.validUntil}
            isOwner={isOwner}
            shortCount={v.gap.short.filter((r) => r.status === 'short').length}
          />
        ) : null}
        {!draft && v.gap.short.some((r) => r.status === 'asked') ? (
          <p className="text-io-ink-2 m-0 text-[12px]">
            Asked suppliers get one reminder after 2 working days if they do not reply. The client
            is never asked about validity.
          </p>
        ) : null}
        {v.drift.map((d) => (
          <p
            key={d.currency}
            className={`m-0 text-[12px] ${d.within ? 'text-io-ink-2' : 'text-io-bad'}`}
          >
            {d.sentence}.
          </p>
        ))}
      </div>
    </Card>
  )
}
