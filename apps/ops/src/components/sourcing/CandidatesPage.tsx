'use client'

import { Button, ButtonLink, Select } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { PageHeader } from '@indus/ops-ui/shell'
import { Tag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useState, useTransition, type ReactElement, type ReactNode } from 'react'
import {
  addAndKeepAction,
  addToRfqAction,
  addTopAAction,
  keepSeparateAction,
  mergeCandidatesAction,
  notSuitableAction,
  retryUnreachableAction,
  websiteFormTextAction,
  widenEquivalentsAction,
} from '../../app/(console)/enquiries/[ref]/suppliers/research/[gapId]/actions/candidates'
import { askNameplateAction } from '../../app/(console)/enquiries/[ref]/suppliers/actions/research'
import DiscoveryStates from './DiscoveryStates'
import type { CandidateView, CandidatesView, ContactRow } from '../../data/research'

/**
 * Board 124 · candidates of one group (S13-T05): one card per candidate with its priority, type, a one-line
 * verdict, what it lists, contacts each "verified on page" with the page or "directory only", delivery to the UAE,
 * risk flags with the page that shows them, and directory duplicates as "Already known". Two clicks put one on
 * the RFQ: Add to this RFQ, then Draft RFQ (the header's one primary).
 */
type Props = { view: CandidatesView }
type Res = { success: true } | { success: false; error: string }

const PRIORITY: Record<'a' | 'b' | 'c', string> = {
  a: 'bg-io-ok-tint text-io-ok',
  b: 'bg-io-accent-tint text-io-accent',
  c: 'bg-io-fill text-io-ink-2',
}

const FILTER_LABEL = {
  region: {
    all: 'all',
    uae: 'UAE',
    gcc: 'GCC',
    india: 'India',
    oem_authorised: 'OEM / authorised',
    china: 'China',
  },
  type: {
    all: 'all',
    manufacturer: 'Manufacturer',
    distributor: 'Distributor',
    stockist: 'Stockist',
    trader: 'Trader',
    marketplace: 'Marketplace',
  },
  risk: { any: 'any', none: 'none', high: 'high' },
} as const

export default function CandidatesPage({ view }: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const base = { runId: view.runId, enquiryRef: view.enquiryRef }

  const act = (label: string, fn: () => Promise<Res>) =>
    start(async () => {
      const r = await fn()
      if (!r.success) toast({ kind: 'error', title: r.error })
      else toast({ kind: 'success', title: label })
      router.refresh()
    })

  const setFilter = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString())
    if (value === null || value === 'all' || value === 'any') next.delete(key)
    else next.set(key, value)
    router.push(`${pathname}?${next.toString()}` as Route)
  }

  const st = view.states
  const go = (href: string) => router.push(href as Route)
  const extra: ReactNode = (
    <>
      {st.noCandidates ? (
        <DiscoveryStates
          state={{
            kind: 'no_candidates',
            detail: st.noCandidates.detail,
            options: [
              {
                value: 'widen',
                title: 'Widen to equivalents',
                sub: 'Search by dimensions and rating, not part number (board 125)',
                onConfirm: () =>
                  act('The equivalents question is in Review', () =>
                    widenEquivalentsAction({ ...base, groupId: view.group.id })
                  ),
              },
              {
                value: 'drawing',
                title: 'Ask the client for a drawing or nameplate photo',
                sub: 'Only these lines wait',
                onConfirm: () =>
                  act('A question for the client is in Review', () =>
                    askNameplateAction({
                      enquiryId: view.enquiryId,
                      enquiryRef: view.enquiryRef,
                      groupId: view.group.id,
                    })
                  ),
              },
              {
                value: 'regret',
                title: 'Regret the lines',
                sub: 'Board 168 · No source found',
                onConfirm: () => go(`/enquiries/${view.enquiryRef}/lines`),
              },
            ],
          }}
        />
      ) : null}
      {st.unreachable ? (
        <DiscoveryStates
          state={{
            kind: 'sources_unreachable',
            count: st.unreachable.count,
            onRetry: () =>
              act('Checked those sites again', () =>
                retryUnreachableAction({ ...base, ids: st.unreachable!.ids.slice(0, 5) })
              ),
          }}
        />
      ) : null}
      {st.allKnown ? (
        <DiscoveryStates
          state={{ kind: 'all_known', shortlistHref: `/enquiries/${view.enquiryRef}/suppliers` }}
        />
      ) : null}
      {st.allHighRisk ? (
        <DiscoveryStates
          state={{
            kind: 'all_high_risk',
            detail: st.allHighRisk.detail,
            options: [
              {
                value: 'known',
                title: st.allHighRisk.knownName
                  ? `Ask ${st.allHighRisk.knownName} only (known)`
                  : 'Ask the known suppliers only',
                sub: 'Keep the thin group as it is',
                onConfirm: () => go(`/enquiries/${view.enquiryRef}/suppliers`),
              },
              {
                value: 'anyway',
                title: 'Add one anyway',
                sub: 'Each flag stays on the supplier record',
                onConfirm: () => window.scrollTo({ top: 0 }),
              },
            ],
          }}
        />
      ) : null}
      {st.duplicates.map((d) => (
        <DiscoveryStates
          key={`${d.keepId}:${d.dropId}`}
          state={{
            kind: 'duplicate',
            detail: `“${d.keepName}” and “${d.dropName}” ${d.why}.`,
            options: [
              {
                value: 'merge',
                title: `Merge into ${d.keepName}`,
                sub: 'Contacts and evidence combined',
                onConfirm: () =>
                  act('Merged', () =>
                    mergeCandidatesAction({ ...base, keepId: d.keepId, dropId: d.dropId })
                  ),
              },
              {
                value: 'separate',
                title: 'Keep separate',
                onConfirm: () =>
                  act('Kept separate', () =>
                    keepSeparateAction({ ...base, aId: d.keepId, bId: d.dropId })
                  ),
              },
            ],
          }}
        />
      ))}
    </>
  )

  const cols: CandidateView[][] = [[], [], []]
  view.candidates.forEach((c, i) => cols[i % 3]!.push(c))

  return (
    <div
      data-template="T2"
      data-built="research-candidates"
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="border-io-line bg-io-card border-b px-6 py-3">
        <PageHeader
          crumb={`Enquiries / ${view.enquiryRef} / Suppliers / ${view.group.title}`}
          title={`Candidates · ${view.group.name}`}
          actions={
            <div className="flex items-center gap-2">
              {view.canAdd ? (
                <Button
                  variant="secondary"
                  disabled={pending || view.topA === 0}
                  onClick={() =>
                    act('Added the top A-priority candidates', () =>
                      addTopAAction({ ...base, groupId: view.group.id })
                    )
                  }
                >
                  Add top 6 A-priority
                </Button>
              ) : null}
              {view.rfq ? (
                <ButtonLink
                  variant="primary"
                  href={`/enquiries/${view.enquiryRef}/rfqs/${view.rfq.ref}`}
                >
                  Draft RFQ {view.rfq.ref} · {view.rfq.recipients}
                </ButtonLink>
              ) : null}
            </div>
          }
        />
      </div>
      <div className="border-io-line bg-io-card flex flex-wrap items-center gap-2 border-b px-6 py-3">
        <Select
          inlineLabel="Region"
          aria-label="Region"
          value={view.filters.region}
          onChange={(e) => setFilter('region', e.target.value)}
          options={Object.entries(FILTER_LABEL.region).map(([value, label]) => ({ value, label }))}
        />
        <Select
          inlineLabel="Type"
          aria-label="Type"
          value={view.filters.type}
          onChange={(e) => setFilter('type', e.target.value)}
          options={Object.entries(FILTER_LABEL.type).map(([value, label]) => ({ value, label }))}
        />
        <Select
          inlineLabel="Risk"
          aria-label="Risk"
          value={view.filters.risk}
          onChange={(e) => setFilter('risk', e.target.value)}
          options={Object.entries(FILTER_LABEL.risk).map(([value, label]) => ({ value, label }))}
        />
        <Button
          size="sm"
          variant={view.filters.verifiedOnly ? 'navy' : 'secondary'}
          aria-pressed={view.filters.verifiedOnly}
          onClick={() => setFilter('verified', view.filters.verifiedOnly ? null : '1')}
          className="rounded-full"
        >
          Verified contacts only
        </Button>
        <span className="text-io-ink-3 ml-auto text-[12.5px]">{view.summary}</span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
        {extra}
        <div className="grid grid-cols-3 items-start gap-4">
          {cols.map((col, ci) => (
            <div key={ci} className="flex min-w-0 flex-col gap-4">
              {col.map((c) => (
                <CandidateCard
                  key={c.id}
                  c={c}
                  canAdd={view.canAdd && !pending}
                  onAdd={() =>
                    act(`${c.name} is on the RFQ as a first contact`, () =>
                      addToRfqAction({ ...base, candidateId: c.id })
                    )
                  }
                  onKeep={() =>
                    act(`${c.name} added to Suppliers`, () =>
                      addAndKeepAction({ ...base, candidateId: c.id })
                    )
                  }
                  onNotSuitable={(reason) =>
                    act('Set aside', () =>
                      notSuitableAction({ ...base, candidateId: c.id, reason })
                    )
                  }
                  formText={() => websiteFormTextAction({ ...base, candidateId: c.id })}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Contact({ row }: { row: ContactRow | null }): ReactElement {
  if (!row) return <span className="text-io-ink-3">— none on site</span>
  return (
    <span className="text-io-ink">
      {row.value}{' '}
      {row.verified ? (
        <>
          <span className="text-io-ok">✓ verified on page</span>{' '}
          {row.href ? (
            <a
              href={row.href}
              target="_blank"
              rel="noreferrer"
              className="text-io-accent hover:text-io-accent-hover io-focus underline underline-offset-2"
            >
              {row.label} ↗
            </a>
          ) : null}
        </>
      ) : (
        <span className="text-io-ink-3">directory only</span>
      )}
    </span>
  )
}

function CandidateCard({
  c,
  canAdd,
  onAdd,
  onKeep,
  onNotSuitable,
  formText,
}: {
  c: CandidateView
  canAdd: boolean
  onAdd: () => void
  onKeep: () => void
  onNotSuitable: (reason: string) => void
  formText: () => Promise<
    { success: true; data: { text: string } } | { success: false; error: string }
  >
}) {
  const [asking, setAsking] = useState(false)
  const [form, setForm] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const onRfq = c.state.kind === 'on_rfq'
  return (
    <article
      aria-labelledby={`c-${c.id}`}
      data-priority={c.priority ?? 'none'}
      className={`rounded-io-card bg-io-card flex flex-col gap-2.5 px-[18px] py-4 ${onRfq ? 'border-io-accent border-2' : 'border-io-line border'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          {c.priority ? (
            <span
              aria-label={`Priority ${c.priority.toUpperCase()}`}
              className={`mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${PRIORITY[c.priority]}`}
            >
              {c.priority.toUpperCase()}
            </span>
          ) : null}
          <div className="flex min-w-0 flex-col">
            <h3 id={`c-${c.id}`} className="text-io-ink m-0 text-[14px] font-medium">
              {c.name}
            </h3>
            <span className="text-io-ink-3 text-[12.5px]">{c.where}</span>
          </div>
        </div>
        <Tag kind="ref" className="shrink-0">
          {c.typeLabel}
        </Tag>
      </div>
      {c.verdict ? <p className="text-io-ink-2 m-0 text-[12.5px]">{c.verdict}</p> : null}
      <dl className="m-0 grid grid-cols-[78px_minmax(0,1fr)] gap-x-2 gap-y-2 text-[12.5px]">
        {c.lists ? (
          <>
            <dt className="text-io-ink-2">Lists</dt>
            <dd className="text-io-ink m-0">{c.lists}</dd>
          </>
        ) : null}
        <dt className="text-io-ink-2">Email</dt>
        <dd className="m-0">
          <Contact row={c.email} />
        </dd>
        <dt className="text-io-ink-2">Phone</dt>
        <dd className="m-0">
          <Contact row={c.phone} />
        </dd>
        {c.ships ? (
          <>
            <dt className="text-io-ink-2">Ships UAE</dt>
            <dd className="text-io-ink m-0">{c.ships}</dd>
          </>
        ) : null}
      </dl>
      {c.flags.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {c.flags.map((f) => (
            <li
              key={f.text}
              className="bg-io-note-warn text-io-banner-warn-ink rounded-io-ctl px-3 py-2 text-[12.5px]"
            >
              <span aria-hidden>! </span>
              <span className="sr-only">Risk: </span>
              {f.text}{' '}
              <a href={f.href} target="_blank" rel="noreferrer" className="io-focus underline">
                evidence ↗
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {c.state.kind === 'known' ? (
        <p className="text-io-ink-2 m-0 text-[12.5px]">
          Already known · supplier since {c.state.since} · {c.state.quotes} quote
          {c.state.quotes === 1 ? '' : 's'} ·{' '}
          <Link
            href={`/suppliers/${c.state.companyId}` as Route}
            className="text-io-accent hover:text-io-accent-hover io-focus underline underline-offset-2"
          >
            Open ↗
          </Link>
        </p>
      ) : null}
      {c.formOnly ? (
        <DiscoveryStates
          state={{
            kind: 'contact_unverifiable',
            name: c.name,
            text: form,
            onFormText: async () => {
              const r = await formText()
              if (r.success) setForm(r.data.text)
            },
          }}
        />
      ) : null}
      {asking ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (reason.trim().length >= 3) onNotSuitable(reason.trim())
          }}
        >
          <label className="sr-only" htmlFor={`r-${c.id}`}>
            Why is it not suitable?
          </label>
          <input
            id={`r-${c.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why not? (e.g. no penetrators)"
            className="rounded-io-ctl border-io-stroke text-io-ink io-focus-field h-8 min-w-0 flex-1 border px-2 text-[12.5px]"
          />
          <Button size="sm" variant="secondary" type="submit" disabled={reason.trim().length < 3}>
            Set aside
          </Button>
        </form>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {onRfq ? (
          <span className="rounded-io-ctl border-io-ok text-io-ok inline-flex h-8 items-center border px-3 text-[12.5px]">
            ✓ On {(c.state as { ref: string }).ref}
          </span>
        ) : c.state.kind === 'open' && canAdd ? (
          <Button size="sm" variant="secondary" onClick={onAdd}>
            Add to this RFQ
          </Button>
        ) : null}
        {c.state.kind !== 'known' && canAdd && c.status !== 'added' ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={onKeep}
            disabled={c.status === 'added_to_rfq'}
          >
            Add and keep
          </Button>
        ) : null}
        {c.state.kind === 'open' && canAdd ? (
          <Button size="sm" variant="ghost" onClick={() => setAsking((v) => !v)}>
            Not suitable
          </Button>
        ) : null}
        {c.site ? (
          <a
            href={c.site}
            target="_blank"
            rel="noreferrer"
            className="text-io-ink-2 hover:text-io-ink io-focus px-2 text-[12.5px]"
          >
            Open site ↗
          </a>
        ) : null}
      </div>
    </article>
  )
}
