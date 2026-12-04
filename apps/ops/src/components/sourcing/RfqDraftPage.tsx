import { RenderedEmail } from '@indus/ops-ui/mail'
import { SignoffTag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import type { RfqDraftView } from '../../data/rfq-draft'
import IdentifierOverride from '../identity/IdentifierOverride'
import RfqEmailBody from './RfqEmailBody'
import { DraftEditor, LanguageSwitch, RfqSwitches } from './RfqDraftControls'

/**
 * Board 135 · RFQ draft per supplier (S12-T04): the page header (crumb, "RFQ to …", First contact, ← previous ·
 * next →), the email exactly as it will go, and the side cards: why the opener sentence, the identifier check on
 * these exact bytes, attachments and format, language, and this supplier's currency and reply-by.
 */
const card = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-5 py-4'

function Mark({ ok }: { ok: boolean }) {
  return (
    <span
      role="img"
      aria-label={ok ? 'Passed' : 'Found'}
      className={`${ok ? 'bg-io-ok-tint text-io-ok' : 'bg-io-bad-tint text-io-bad'} rounded-io-pill grid size-5 flex-none place-items-center text-[11px] font-semibold`}
    >
      {ok ? '✓' : '!'}
    </span>
  )
}

export default function RfqDraftPage({ view }: { view: RfqDraftView }) {
  const c = view.current
  const hrefFor = (supplierId: string) =>
    `/enquiries/${view.enquiryRef}/rfqs/${view.rfqRef}?supplier=${supplierId}` as Route
  const host = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '')
  return (
    <div data-built="rfq-draft" className="flex min-h-0 flex-1 flex-col">
      <header className="border-io-line bg-io-card flex items-center justify-between gap-4 border-b px-7 py-3.5">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="text-io-ink-3 text-[11.5px]">
            <Link href={'/review' as Route} className="hover:text-io-ink io-focus">
              Review
            </Link>{' '}
            /{' '}
            <Link
              href={`/enquiries/${view.enquiryRef}/suppliers` as Route}
              className="hover:text-io-ink io-focus"
            >
              {view.enquiryRef}
            </Link>{' '}
            /{' '}
            <Link
              href={`/enquiries/${view.enquiryRef}/rfqs/${view.rfqRef}` as Route}
              className="hover:text-io-ink io-focus"
            >
              {view.rfqRef}
            </Link>
          </nav>
          <h1 className="text-io-ink m-0 text-[18px] font-medium">
            {c ? `RFQ to ${c.supplier}` : view.rfqRef}
          </h1>
        </div>
        <div className="flex items-center gap-5 text-[13px]">
          {c?.firstContact ? (
            <span className="bg-io-accent-tint text-io-accent rounded-io-pill px-2.5 py-0.5 text-[12px]">
              First contact
            </span>
          ) : null}
          {view.prev ? (
            <Link
              href={hrefFor(view.prev.supplierId)}
              className="text-io-ink-2 hover:text-io-ink io-focus"
            >
              ← {view.prev.short}
            </Link>
          ) : null}
          {view.next ? (
            <Link
              href={hrefFor(view.next.supplierId)}
              className="text-io-ink-2 hover:text-io-ink io-focus"
            >
              {view.next.short} →
            </Link>
          ) : null}
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_440px] items-start gap-5 overflow-auto px-7 py-5">
        <div className="flex min-w-0 flex-col gap-4">
          {c?.draft ? (
            <RenderedEmail
              subject={c.draft.subject}
              from={c.draft.from}
              to={c.draft.to}
              {...(c.draft.cc ? { cc: c.draft.cc } : {})}
              time="Draft"
              attachments={c.draft.attachments.map((name) => ({ name, fileType: 'PDF' as const }))}
              body={
                <RfqEmailBody
                  text={c.draft.bodyText}
                  linesBlock={view.linesBlock}
                  lines={view.lines}
                  opener={c.opener.generic ? null : c.opener.sentence}
                />
              }
            />
          ) : (
            <section className={card} aria-label="No draft yet">
              <p className="text-io-ink-2 m-0 text-[13px]">
                No draft yet for this supplier. Draft the RFQs from the Suppliers tab; they arrive
                here and in Review.
              </p>
            </section>
          )}
          <DraftEditor key={c?.draft?.outboundId ?? 'none'} view={view} />
        </div>

        <aside aria-label="About this draft" className="flex flex-col gap-4">
          <section aria-labelledby="why-title" className={card}>
            <header className="flex items-center justify-between">
              <h2 id="why-title" className="io-eyebrow m-0">
                Why this sentence
              </h2>
              <span className="bg-io-navy rounded-io-tag px-2 py-0.5 text-[10.5px] font-semibold tracking-wide text-white uppercase">
                Assistant
              </span>
            </header>
            {c?.opener.url && !c.opener.generic ? (
              <div className="flex items-start gap-3">
                <Mark ok />
                <div className="min-w-0 flex-1">
                  <p className="text-io-ink m-0 truncate text-[13px]">{host(c.opener.url)}</p>
                  <p className="text-io-ink-3 m-0 text-[12.5px]">{c.opener.sentence}</p>
                </div>
                <a
                  href={c.opener.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-io-accent hover:text-io-accent-hover io-focus flex-none text-[12.5px]"
                >
                  Page ↗
                </a>
              </div>
            ) : (
              <p className="text-io-ink-2 m-0 text-[13px]">
                Generic opener: no page on the supplier’s own site could be cited.
              </p>
            )}
            <p className="text-io-ink-3 m-0 text-[12.5px]">
              Each supplier gets its own sentence. Without a page to cite, the opener stays generic
              and is marked so.
            </p>
          </section>

          <section aria-labelledby="check-title" className={card}>
            <h2 id="check-title" className="io-eyebrow m-0">
              Identifier check
            </h2>
            {c?.check.ran ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {c.check.rows.map((r) => (
                  <li
                    key={r.key}
                    className="border-io-line flex items-start gap-3 border-t py-3 first:border-t-0"
                  >
                    <Mark ok={r.ok} />
                    <div className="min-w-0 flex-1">
                      <p className="text-io-ink m-0 text-[13px]">{r.label}</p>
                      <p className="text-io-ink-3 m-0 text-[12.5px]">{r.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-io-warn m-0 text-[13px]">
                Not checked yet: this draft cannot be approved until it is.
              </p>
            )}
            {c?.check.model ? (
              <p className="text-io-ink-3 m-0 text-[12px]">{c.check.model}</p>
            ) : null}
            {c?.check.overrideReason ? (
              <p className="text-io-ink-2 m-0 text-[12px]">
                Overridden by the Owner: {c.check.overrideReason}
              </p>
            ) : view.isOwner && c?.check.overridable && c.check.runId ? (
              <IdentifierOverride runId={c.check.runId} />
            ) : null}
          </section>

          <section aria-labelledby="format-title" className={card}>
            <h2 id="format-title" className="io-eyebrow m-0">
              Attachments and format
            </h2>
            <RfqSwitches view={view} />
            <h3 className="io-eyebrow m-0 mt-1">Language</h3>
            <LanguageSwitch view={view} />
            <p className="text-io-ink-3 m-0 text-[12.5px]">
              Bilingual adds one Chinese line under the opener for China makers.
            </p>
          </section>

          {c ? (
            <section aria-labelledby="supplier-title" className={card}>
              <h2 id="supplier-title" className="io-eyebrow m-0">
                This supplier
              </h2>
              <dl className="m-0 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
                <dt className="text-io-ink-3">Currency</dt>
                <dd className="text-io-ink m-0">
                  {c.currency ?? '—'}
                  {c.currencyReason ? (
                    <span className="text-io-ink-3"> · {c.currencyReason}</span>
                  ) : null}
                </dd>
                <dt className="text-io-ink-3">Reply by</dt>
                <dd className="text-io-ink m-0">{c.replyBy ?? '—'}</dd>
                <dt className="text-io-ink-3">Status</dt>
                <dd className="text-io-ink m-0">{c.status.replace('_', ' ')}</dd>
              </dl>
              {view.templateAwaitingSignoff ? <SignoffTag /> : null}
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
