import type { Route } from 'next'
import { ButtonLink } from '@indus/ops-ui/controls'
import type { PartialPanel as Panel } from '../../../data/partial'
import FollowUpPreference from './FollowUpPreference'

/**
 * Board 158 · Partial quotation now, rest later (S23-T03, Quotation tab panel): send the priced lines now with the
 * rest printed "Price to follow", or wait for the late supplier (named here: this screen is internal; the client
 * document never names a supplier). The client's preference for the rest is kept on the client. One primary:
 * Send n of m now.
 */
export default function PartialPanel({ p }: { p: Panel }) {
  const nos = p.toFollow.map((l) => l.lineNo)
  const late = [...new Set(p.toFollow.flatMap((l) => l.late))]
  return (
    <div
      data-built="partial-panel"
      className="mx-auto flex w-full max-w-[920px] flex-col gap-5 px-6 py-5"
    >
      <div className="grid grid-cols-2 gap-4">
        <section
          aria-label="Send now"
          className="bg-io-card border-io-accent rounded-io-card flex flex-col gap-3 border px-5 py-4"
        >
          <h2 className="io-eyebrow m-0">Suggested</h2>
          <p className="m-0 text-[14px] font-medium">
            Send {p.priced} of {p.total} lines now; line{nos.length === 1 ? '' : 's'}{' '}
            {nos.join(', ')} to follow
          </p>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            Printed “Price to follow”. The clock gives up after 10 working days unless you extend
            it.
          </p>
          <div>
            <ButtonLink
              variant="primary"
              href={`/enquiries/${p.enquiryRef}/quotation?send=1` as Route}
            >
              Send {p.priced} of {p.total} now
            </ButtonLink>
          </div>
        </section>
        <section
          aria-label="Wait"
          className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border px-5 py-4"
        >
          <h2 className="io-eyebrow m-0">Or</h2>
          <p className="m-0 text-[14px] font-medium">
            Wait for {late.length ? late.join(', ') : 'the late supplier'}
            {p.daysPastDeadline ? ` (deadline missed by ~${p.daysPastDeadline} days)` : ''}
          </p>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            {p.deadline
              ? `The client asked for the quotation by ${p.deadline}.`
              : 'No deadline was given.'}
          </p>
          <div>
            <ButtonLink variant="secondary" href={`/enquiries/${p.enquiryRef}/rfqs` as Route}>
              Open RFQs
            </ButtonLink>
          </div>
        </section>
      </div>
      <section aria-label="Lines to follow" className="flex flex-col gap-2">
        <h2 className="io-eyebrow m-0">Lines without a price</h2>
        <ul className="bg-io-card border-io-line rounded-io-card m-0 flex list-none flex-col border p-0 text-[13px]">
          {p.toFollow.map((l) => (
            <li key={l.lineNo} className="border-io-line border-b px-4 py-2.5 last:border-b-0">
              <span className="font-medium">Line {l.lineNo}</span> · {l.description}
              {l.late.length ? (
                <span className="text-io-ink-2 block text-[12px]">
                  Waiting on {l.late.join(', ')}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      {p.clientId ? (
        <section aria-label="The rest follows as" className="flex flex-col gap-2">
          <FollowUpPreference
            enquiryRef={p.enquiryRef}
            clientId={p.clientId}
            value={p.preference}
          />
        </section>
      ) : null}
    </div>
  )
}
