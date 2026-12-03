import type { Route } from 'next'
import Link from 'next/link'
import { Check } from '@indus/ops-ui/status'
import type { WebsiteSubmissionView } from '../../data/website-submissions'

/**
 * Board 233's left column: the submission as the visitor sent it (received time and where from, the contact,
 * attachments, the message), then the enquiry's lines with each line's catalogue link and history. A spam,
 * refused or merged submission says so above the message (board 238 states).
 */
export default function WebsiteSubmissionPane({ s }: { s: WebsiteSubmissionView }) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section
        aria-label="Submission"
        className="bg-io-card border-io-line rounded-io-card flex flex-col gap-4 border p-5"
      >
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="io-eyebrow m-0">Submission · {s.receivedLabel}</h2>
          <p className="text-io-ink-3 m-0 text-[12px]">{s.source}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-10 gap-y-3">
          {s.kv.map((p) => (
            <div key={p.label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-io-ink-3 text-[12.5px]">{p.label}</dt>
              <dd className="m-0 truncate text-[13px]">{p.value}</dd>
            </div>
          ))}
        </dl>
        {s.status === 'spam' ? (
          <p
            role="status"
            className="bg-io-warn-tint text-io-warn rounded-io-ctl m-0 px-3.5 py-2.5 text-[12.5px]"
          >
            Closed as spam, not acknowledged{s.spamReason ? `: ${s.spamReason}` : ''}.
          </p>
        ) : null}
        {s.status === 'rejected' ? (
          <p
            role="status"
            className="bg-io-bad-tint text-io-bad rounded-io-ctl m-0 px-3.5 py-2.5 text-[12.5px]"
          >
            The website sent data Operations could not read
            {s.rejectReason ? `: ${s.rejectReason}` : ''}. The website still has it.
          </p>
        ) : null}
        {s.refused.length ? (
          <p
            role="status"
            className="bg-io-warn-tint text-io-warn rounded-io-ctl m-0 px-3.5 py-2.5 text-[12.5px]"
          >
            {s.refused.map((r) => `${r.filename}, ${r.why}.`).join(' ')} The acknowledgement asks
            for it by email.
          </p>
        ) : null}
        {s.callbackMerged ? (
          <p
            role="status"
            className="bg-io-accent-tint text-io-ink-2 rounded-io-ctl m-0 px-3.5 py-2.5 text-[12.5px]"
          >
            Merged: the call-back is attached to {s.callbackMerged.ref} and the call opens the
            enquiry.
          </p>
        ) : null}
        {s.merged ? (
          <p
            role="status"
            className="bg-io-accent-tint text-io-ink-2 rounded-io-ctl m-0 px-3.5 py-2.5 text-[12.5px]"
          >
            Merged into {s.merged.ref ?? 'an earlier request'}: the same visitor wrote again or
            asked for a call minutes apart.
          </p>
        ) : null}
        {s.message ? (
          <div className="bg-io-fill border-io-line rounded-io-ctl flex flex-col gap-1.5 border px-4 py-3">
            <p className="io-eyebrow text-io-ink-2 m-0">Message</p>
            <p className="m-0 text-[13px] leading-[1.55] whitespace-pre-line">{s.message}</p>
          </div>
        ) : null}
      </section>

      {s.lines.length ? (
        <section
          aria-label="Lines"
          className="bg-io-card border-io-line rounded-io-card flex flex-col border"
        >
          <ol className="m-0 flex list-none flex-col p-0">
            {s.lines.map((l) => (
              <li
                key={l.no}
                className="border-io-line grid grid-cols-[minmax(0,1fr)_72px_minmax(0,260px)] items-start gap-4 border-b px-5 py-4 last:border-b-0"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="m-0 text-[13px] font-medium">{l.description}</p>
                  <p className="text-io-ink-3 m-0 text-[12px]">
                    {l.sku ?? 'No catalogue item'}
                    {l.productUrl ? (
                      <>
                        {' · '}
                        <a
                          href={l.productUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-io-accent io-focus rounded-io-tag"
                        >
                          Product page ↗
                        </a>
                      </>
                    ) : null}
                  </p>
                </div>
                <p className="m-0 text-[13px] tabular-nums">{l.qty}</p>
                <div className="flex min-w-0 flex-col gap-0.5">
                  {l.history.quoted ? (
                    <p className="m-0 flex items-start gap-2 text-[12.5px] leading-[1.45]">
                      <Check mark="ok" label="Quoted before" className="mt-px" />
                      <span>
                        Quoted {l.history.quoted}×
                        {l.history.last ? ` · last ${l.history.last}` : ''}
                      </span>
                    </p>
                  ) : (
                    <p className="text-io-ink-3 m-0 text-[12.5px]">Not quoted before</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : s.noLines ? (
        <section
          aria-label="Lines"
          className="bg-io-card border-io-line rounded-io-card flex items-center justify-between gap-4 border px-5 py-4"
        >
          <div className="flex flex-col gap-0.5">
            <p className="m-0 text-[13px] font-medium">No lines in this request</p>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              The Assistant drafted a question asking for part numbers or nameplate photos.
            </p>
          </div>
          {s.noLines.cardRef ? (
            <Link
              href={`/review?card=${s.noLines.cardRef}` as Route}
              className="text-io-accent io-focus rounded-io-tag text-[12.5px] whitespace-nowrap underline underline-offset-2"
            >
              Open the question
            </Link>
          ) : null}
        </section>
      ) : s.enquiry && s.kind === 'website_rfq' ? (
        <section
          aria-label="Lines"
          className="bg-io-card border-io-line rounded-io-card border px-5 py-4"
        >
          <p className="text-io-ink-3 m-0 text-[12.5px]">
            No lines yet. The Assistant is reading the message and files, or asking the visitor for
            part numbers.
          </p>
        </section>
      ) : null}
    </div>
  )
}
