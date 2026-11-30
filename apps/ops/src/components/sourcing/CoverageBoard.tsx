'use client'

import { Button, Checkbox } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { Chip, SignoffTag, Tag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  askNameplateAction,
  startResearchAction,
} from '../../app/(console)/enquiries/[ref]/suppliers/actions/research'
import type { CoverageCard, CoverageView } from '../../data/research'
import DiscoveryStates from './DiscoveryStates'

/**
 * Board 122 · coverage gaps (S13-T03): the trade groups, uncovered first, then thin, then covered, each with its
 * known suppliers; and the discovery panel (method, groups chosen, estimate, cap, the #11 level, "Not this").
 * Ticking a group's box chooses what a run covers; uncovered and thin groups start ticked. The header's Find
 * suppliers is the one primary of the page (one-primary rule), so the panel's button is secondary.
 */
type Props = { view: CoverageView }

const CHIP: Record<
  CoverageCard['coverage'],
  { tone: 'bad' | 'warn' | 'ok'; label: (n: number) => string }
> = {
  uncovered: { tone: 'bad', label: () => 'No known supplier' },
  thin: { tone: 'warn', label: () => 'Only 1 supplier · ask more?' },
  covered: { tone: 'ok', label: (n) => `Covered · ${n}` },
}

export default function CoverageBoard({ view }: Props) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const initial =
    view.focus && view.focus !== 'all'
      ? [view.focus]
      : view.cards.filter((c) => c.coverage !== 'covered').map((c) => c.id)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(initial))

  const find = (ids: readonly string[]) =>
    start(async () => {
      const r = await startResearchAction({
        enquiryId: view.enquiryId,
        enquiryRef: view.enquiryRef,
        groupIds: [...ids],
      })
      if (!r.success) {
        toast({ kind: 'error', title: r.error })
        return
      }
      router.push(`/enquiries/${view.enquiryRef}/suppliers/research/${r.data.runId}` as Route)
    })

  const nameplate = (groupId: string) =>
    start(async () => {
      const r = await askNameplateAction({
        enquiryId: view.enquiryId,
        enquiryRef: view.enquiryRef,
        groupId,
      })
      if (!r.success) toast({ kind: 'error', title: r.error })
      else toast({ kind: 'success', title: 'A question for the client is in Review' })
      router.refresh()
    })

  const toggle = (id: string) =>
    setChosen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const cols: CoverageCard[][] = [[], []]
  view.cards.forEach((c, i) => cols[i % 2]!.push(c))
  const chosenUncovered = view.cards.filter(
    (c) => chosen.has(c.id) && c.coverage === 'uncovered'
  ).length
  const chosenThin = view.cards.filter((c) => chosen.has(c.id) && c.coverage === 'thin').length
  const chosenOther = chosen.size - chosenUncovered - chosenThin
  const headline = [
    chosenUncovered
      ? `${chosenUncovered} uncovered group${chosenUncovered === 1 ? '' : 's'}`
      : null,
    chosenThin ? `widen ${chosenThin} thin one${chosenThin === 1 ? '' : 's'}` : null,
    chosenOther ? `${chosenOther} covered group${chosenOther === 1 ? '' : 's'}` : null,
  ].filter(Boolean)

  return (
    <div
      data-built="enquiry-coverage"
      className="grid grid-cols-[minmax(0,1fr)_380px] items-start gap-5"
    >
      <div className="flex min-w-0 flex-col gap-4">
        {view.uncovered + view.thin === 0 ? (
          <DiscoveryStates state={{ kind: 'all_covered' }} />
        ) : null}
        <div className="grid grid-cols-2 items-start gap-4">
          {cols.map((col, ci) => (
            <div key={ci} className="flex min-w-0 flex-col gap-4">
              {col.map((c) => (
                <GroupCard
                  key={c.id}
                  c={c}
                  enquiryRef={view.enquiryRef}
                  chosen={chosen.has(c.id)}
                  canStart={view.canStart && !view.running && !pending}
                  onToggle={() => toggle(c.id)}
                  onFind={() => find([c.id])}
                  onNameplate={() => nameplate(c.id)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <aside aria-label="Discovery" className="flex min-w-0 flex-col gap-4">
        <section
          id="discovery"
          aria-labelledby="discovery-title"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
        >
          <span className="io-eyebrow">Discovery</span>
          <h2 id="discovery-title" className="text-io-ink m-0 text-[15px] leading-snug font-medium">
            {headline.length
              ? `Find suppliers for ${headline.join(' and ')}`
              : 'Choose the groups to search'}
          </h2>
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
            Researches UAE → GCC → India → OEM and authorised channels → China, verifies every
            contact on a page, and adds nothing to an RFQ without you. The client’s name is never
            part of a search.
          </p>
          <dl className="rounded-io-control border-io-line m-0 flex flex-col gap-1.5 border px-3 py-2.5 text-[12.5px]">
            <div className="flex justify-between gap-3">
              <dt className="text-io-ink-2">Groups</dt>
              <dd className="text-io-ink m-0 tabular-nums">
                {chosen.size} of {view.total}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-io-ink-2">Estimated cost</dt>
              <dd className="text-io-ink m-0 tabular-nums">{view.estimate}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-io-ink-2">Cap per enquiry</dt>
              <dd className="text-io-ink m-0 flex items-center gap-2 tabular-nums">
                {view.capAwaitingSignoff ? <SignoffTag /> : null}USD {view.capUsd}
              </dd>
            </div>
          </dl>
          {view.running ? (
            <Link
              href={
                `/enquiries/${view.enquiryRef}/suppliers/research/${view.running.runId}` as Route
              }
              className="text-io-accent hover:text-io-accent-hover io-focus text-[13px]"
            >
              A search is running · open it →
            </Link>
          ) : view.canStart ? (
            <Button
              variant="secondary"
              className="w-full"
              disabled={pending || chosen.size === 0}
              onClick={() => find([...chosen])}
            >
              Find suppliers
            </Button>
          ) : null}
        </section>

        <section
          aria-labelledby="autopilot-title"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2.5 border px-[18px] py-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span id="autopilot-title" className="io-eyebrow">
              Autopilot
            </span>
            <Tag kind="level">{view.levelLabel}</Tag>
          </div>
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
            Research new suppliers · cap USD {view.capUsd} per enquiry. At this setting the run{' '}
            {view.levelLabel === 'Does it, tells you'
              ? 'starts on its own when a group has no supplier, and the candidates arrive in Review.'
              : 'is proposed in Review when a group has no supplier; Find suppliers here starts it now.'}
          </p>
          <Link
            href={'/assistant/autopilot?action=research_suppliers' as Route}
            className="text-io-accent hover:text-io-accent-hover io-focus text-[12.5px]"
          >
            Change in Autopilot ↗
          </Link>
        </section>

        <section
          aria-labelledby="not-this-title"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2.5 border px-[18px] py-4"
        >
          <span id="not-this-title" className="io-eyebrow">
            Not this
          </span>
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
            Adding a principal (boards 50–52) is for a long-term line card. A researched supplier
            can be on an RFQ today as Contact-only (board 126).
          </p>
        </section>
      </aside>
    </div>
  )
}

function GroupCard({
  c,
  enquiryRef,
  chosen,
  canStart,
  onToggle,
  onFind,
  onNameplate,
}: {
  c: CoverageCard
  enquiryRef: string
  chosen: boolean
  canStart: boolean
  onToggle: () => void
  onFind: () => void
  onNameplate: () => void
}) {
  const chip = CHIP[c.coverage]
  const tint =
    c.coverage === 'uncovered'
      ? 'bg-io-bad-hover-tint border-io-bad-hover-line'
      : 'bg-io-card border-io-line'
  return (
    <section
      aria-labelledby={`g-${c.id}`}
      data-coverage={c.coverage}
      className={`rounded-io-card flex flex-col gap-2.5 border px-[18px] py-4 ${tint}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          {canStart && c.coverage !== 'covered' ? (
            <Checkbox
              checked={chosen}
              onChange={onToggle}
              aria-label={`Include ${c.name} in the search`}
              className="mt-0.5"
            />
          ) : null}
          <h3 id={`g-${c.id}`} className="text-io-ink m-0 text-[14.5px] font-medium">
            {c.title}
          </h3>
        </div>
        {c.coverage !== 'uncovered' ? (
          <Chip tone={chip.tone} label={chip.label(c.suppliers.length)} />
        ) : null}
      </div>
      {c.coverage === 'uncovered' ? (
        <div>
          <Chip tone="bad" label="No known supplier" />
        </div>
      ) : null}
      <p className="text-io-ink-2 m-0 text-[12.5px]">{c.summary}</p>
      {c.suppliers.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {c.suppliers.map((s) => (
            <li
              key={s.id}
              className="rounded-io-control border-io-line bg-io-card text-io-ink border px-2.5 py-1 text-[12.5px]"
            >
              {s.label}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-io-ink-3 m-0 text-[12.5px]">No known supplier for these parts</p>
      )}
      {c.research ? (
        <Link
          href={
            `/enquiries/${enquiryRef}/suppliers/research/${c.research.runId}${c.coverage === 'covered' ? '' : `?group=${c.id}`}` as Route
          }
          className="text-io-accent hover:text-io-accent-hover io-focus text-[12.5px]"
        >
          {c.research.status === 'running' || c.research.status === 'queued'
            ? 'Searching now →'
            : 'Candidates found →'}
        </Link>
      ) : null}
      {canStart && c.coverage === 'uncovered' ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={onFind}>
            Find suppliers
          </Button>
          <Button size="sm" variant="secondary" onClick={onNameplate}>
            Ask client for nameplate
          </Button>
        </div>
      ) : canStart && c.coverage === 'thin' ? (
        <div>
          <Button size="sm" variant="secondary" onClick={onFind}>
            Find more suppliers
          </Button>
        </div>
      ) : null}
    </section>
  )
}
