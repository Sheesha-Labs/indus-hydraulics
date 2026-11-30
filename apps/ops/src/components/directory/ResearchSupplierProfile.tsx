import { Tag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import type { ResearchProvenance } from '../../data/research-supplier'
import ConfirmTypeButton from './ConfirmTypeButton'

/**
 * Board 126 · a supplier added from research (S13-T06): Contact-only. Where it came from, each contact with its
 * source page (or directory only, never used for sending), the categories so far, the tiers and what triggers the
 * checks. Sending an RFQ needs no onboarding; a first supplier PO or payment does.
 */
const card = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4'

function Mark({ ok }: { ok: boolean }) {
  return (
    <span
      aria-hidden
      className={`mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] ${ok ? 'bg-io-ok-tint text-io-ok' : 'bg-io-warn-tint text-io-banner-warn-ink'}`}
    >
      {ok ? '✓' : '!'}
    </span>
  )
}

export function ProvenanceCard({ p }: { p: ResearchProvenance }) {
  return (
    <section aria-labelledby="prov-title" className={card}>
      <span id="prov-title" className="io-eyebrow">
        Where it came from
      </span>
      <p className="m-0 flex flex-wrap items-center gap-2 text-[13px]">
        <Tag kind="assistant">Assistant</Tag>
        <span className="text-io-ink">
          Research run {p.runDate},{' '}
          <Link
            href={`/enquiries/${p.enquiryRef}/suppliers` as Route}
            className="text-io-accent hover:text-io-accent-hover io-focus underline underline-offset-2"
          >
            {p.enquiryRef}
          </Link>
          {p.groupLabel ? ` · ${p.groupLabel}` : ''}
          {p.addedBy ? ' · added by ' : ''}
        </span>
        {p.addedBy ? <Tag kind="count">{p.addedBy}</Tag> : null}
        {p.addedAt ? <span className="text-io-ink">{p.addedAt}</span> : null}
      </p>
      <dl className="rounded-io-control border-io-line m-0 flex flex-col gap-1.5 border px-3 py-2.5 text-[12.5px]">
        <div className="flex justify-between gap-3">
          <dt className="text-io-ink-2">Country</dt>
          <dd className="text-io-ink m-0">{p.place}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-io-ink-2">Type</dt>
          <dd className="text-io-ink m-0 flex items-center gap-2">
            {p.type} ·{' '}
            {p.typeConfirmedBy
              ? `Assistant’s guess, confirmed by ${p.typeConfirmedBy}`
              : 'Assistant’s guess'}
            {!p.typeConfirmedBy ? <ConfirmTypeButton supplierId={p.supplierId} /> : null}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-io-ink-2">Website</dt>
          <dd className="text-io-ink m-0">
            {p.website ? (
              <a
                href={p.website}
                target="_blank"
                rel="noreferrer"
                className="io-focus hover:text-io-accent"
              >
                {p.domain ?? p.website}
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-io-ink-2">Priority when found</dt>
          <dd className="text-io-ink m-0">{p.priority ?? '—'}</dd>
        </div>
      </dl>
    </section>
  )
}

export function ContactEvidenceList({ p }: { p: ResearchProvenance }) {
  return (
    <section aria-labelledby="ev-title" className={card}>
      <span id="ev-title" className="io-eyebrow">
        Contacts · each with its source page
      </span>
      <ul className="m-0 flex list-none flex-col p-0">
        {p.contacts.map((c) => (
          <li
            key={c.key}
            className="border-io-line flex items-start justify-between gap-3 border-t py-3"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <Mark ok={c.verified} />
              <div className="flex min-w-0 flex-col">
                <span className="text-io-ink text-[13px]">
                  <span className="sr-only">{c.verified ? 'Verified: ' : 'Directory only: '}</span>
                  {c.value}
                </span>
                <span className="text-io-ink-2 text-[12.5px]">{c.detail}</span>
              </div>
            </div>
            {c.href ? (
              <a
                href={c.href}
                target="_blank"
                rel="noreferrer"
                className="text-io-accent hover:text-io-accent-hover io-focus shrink-0 text-[12.5px]"
              >
                {c.hrefLabel}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-io-ink-2 m-0 text-[12.5px]">
        No guessed addresses. A contact without a page is marked and never used for sending.
      </p>
    </section>
  )
}

export function CategoriesCard({ p }: { p: ResearchProvenance }) {
  return (
    <section aria-labelledby="cat-title" className={card}>
      <span id="cat-title" className="io-eyebrow">
        Categories so far
      </span>
      {p.categories.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {p.categories.map((c) => (
            <li
              key={c}
              className="rounded-io-control border-io-line text-io-ink border px-2.5 py-1 text-[12.5px]"
            >
              {c}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-io-ink-2 m-0 text-[12.5px]">
        Grows as they quote. The Assistant suggests them first next time these categories appear.
      </p>
    </section>
  )
}

const TIERS = [
  {
    key: 'contact_only',
    title: 'Contact-only',
    text: 'Can receive RFQs and quote. No documents needed.',
  },
  {
    key: 'trial',
    title: 'Trial',
    text: 'Supplier PO up to the trial limit after trade licence, bank letter and sanctions check (P09).',
  },
  {
    key: 'approved',
    title: 'Approved',
    text: 'Full line card, payments without extra checks (P09, P21).',
  },
] as const

export function TierExplainer() {
  return (
    <section aria-labelledby="tiers-title" className={card}>
      <span id="tiers-title" className="io-eyebrow">
        Tiers
      </span>
      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
        {TIERS.map((t) => {
          const now = t.key === 'contact_only'
          return (
            <li
              key={t.key}
              aria-current={now ? 'step' : undefined}
              className={`rounded-io-control flex items-start gap-2.5 border px-3.5 py-3 ${now ? 'border-io-accent bg-io-accent-wash border-2' : 'border-io-line'}`}
            >
              <span
                aria-hidden
                className={`mt-0.5 inline-flex size-4 shrink-0 rounded-full border ${now ? 'border-io-accent border-[5px]' : 'border-io-stroke'}`}
              />
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-io-ink flex items-center gap-2 text-[13px] font-medium">
                  {t.title}
                  {now ? <Tag kind="count">Now</Tag> : null}
                </span>
                <span className="text-io-ink-2 text-[12.5px]">{t.text}</span>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export function ChecksTriggers() {
  const rows = [
    { ok: true, title: 'Sending an RFQ', text: 'Nothing needed' },
    { ok: false, title: 'First supplier PO', text: 'Asks for Trial: documents and checks (P09)' },
    { ok: false, title: 'First payment', text: 'Bank details verified by call-back (P21)' },
  ]
  return (
    <section aria-labelledby="checks-title" className={card}>
      <span id="checks-title" className="io-eyebrow">
        What triggers the checks
      </span>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) => (
          <li key={r.title} className="border-io-line flex items-start gap-2.5 border-t py-3">
            <Mark ok={r.ok} />
            <div className="flex flex-col">
              <span className="text-io-ink text-[13px]">{r.title}</span>
              <span className="text-io-ink-2 text-[12.5px]">{r.text}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
