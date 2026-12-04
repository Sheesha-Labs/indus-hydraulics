import type { Route } from 'next'
import { ButtonLink } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import type { CoverageView } from '../../../data/partial'
import { ExtendButton, SendFollowUpButtons } from './LineFollowActions'

/**
 * Board 170 · Partial quotation and "to follow" (S23-T03, Overview tab): the coverage, each line to follow with its
 * clock ("Day 3 of 10", the give-up date set 10 working days after the quotation, Autopilot › Quotations), and what
 * can be done: send the price once it is in, or at the give-up date regret it (the Assistant's card in Review), give
 * it five more working days or look for another source.
 */
export default function ToFollowPanel({ v, enquiryId }: { v: CoverageView; enquiryId: string }) {
  const priced = v.lines.filter((l) => l.priced)
  return (
    <section
      aria-label="Lines to follow"
      data-built="to-follow"
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border px-5 py-4"
    >
      <p className="m-0 flex flex-wrap items-center gap-2 text-[13px]">
        <Chip tone={v.coverage.toFollow ? 'warn' : 'ok'} label={v.coverage.sentence} />
        {v.quotation ? (
          <span className="text-io-ink-2">
            {v.quotation.number} sent {v.quotation.sentAt}; the rest follows
            {v.preference === 'ask_each_time' ? '' : ` as a ${v.preference}`}.
          </span>
        ) : null}
      </p>
      <ul className="m-0 flex list-none flex-col p-0 text-[13px]">
        {v.lines.map((l) => (
          <li
            key={l.lineId}
            className="border-io-line flex flex-wrap items-center justify-between gap-3 border-t py-2.5 first:border-t-0"
          >
            <span className="min-w-0">
              <span className="font-medium">Line {l.lineNo}</span> · {l.description}
              <span className="text-io-ink-2 block text-[12px]">
                {l.priced
                  ? 'Price in'
                  : l.clock
                    ? `${l.clock} · gives up ${l.giveUpAt}`
                    : 'Clock starts at the next check'}
                {l.followBy ? ` · promised by ${l.followBy}` : ''}
                {l.extensions ? ` · extended ${l.extensions}×` : ''}
              </span>
            </span>
            {!l.priced && l.due ? (
              <span className="flex flex-wrap items-center gap-2">
                <ButtonLink
                  size="sm"
                  variant="secondary"
                  href={`/review?record=${encodeURIComponent(`enquiry:${enquiryId}`)}` as Route}
                >
                  Send line regret
                </ButtonLink>
                <ExtendButton enquiryRef={v.enquiryRef} lineId={l.lineId} />
                <ButtonLink
                  size="sm"
                  variant="ghost"
                  href={`/enquiries/${v.enquiryRef}/suppliers?gap=${l.lineId}` as Route}
                >
                  Another source
                </ButtonLink>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {priced.length ? (
        <div className="border-io-line flex flex-col gap-2 border-t pt-3">
          <p className="m-0 text-[13px]">
            Line{priced.length === 1 ? '' : 's'} {priced.map((l) => l.lineNo).join(', ')}{' '}
            {priced.length === 1 ? 'has' : 'have'} a price: send{' '}
            {priced.length === 1 ? 'it' : 'them'} to the client.
          </p>
          <SendFollowUpButtons enquiryRef={v.enquiryRef} suggested={v.suggested} />
        </div>
      ) : null}
    </section>
  )
}
