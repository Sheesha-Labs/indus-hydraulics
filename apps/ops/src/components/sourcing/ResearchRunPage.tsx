'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip, Tag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import {
  extendCapAction,
  resumeRunAction,
  stopRunAction,
} from '../../app/(console)/enquiries/[ref]/suppliers/research/[gapId]/actions/run'
import type { RunGroup, RunView } from '../../data/research'
import { useLiveKeys } from '../../lib/live-keys'
import DiscoveryStates from './DiscoveryStates'

/**
 * Board 123 · research run in progress (S13-T04): the running group's brief, the regions in order, the search
 * text (the part spec only), the other groups, the cost meter against the cap, and candidates as they land. It
 * follows the live key `record:<ENQ>.research` (5 s while the run is going, the shared 30 s otherwise) and
 * refreshes the server render on a change; nothing holds a connection. Stop is the only action (no primary).
 */
type Props = { view: RunView }

const GROUP_CHIP: Record<
  RunGroup['status'],
  { tone: 'acc' | 'ok' | 'n' | 'warn' | 'bad'; label: string }
> = {
  running: { tone: 'acc', label: 'Running' },
  done: { tone: 'ok', label: 'Done' },
  queued: { tone: 'n', label: 'Queued' },
  stopped: { tone: 'n', label: 'Stopped' },
  cap: { tone: 'warn', label: 'Cap reached' },
  failed: { tone: 'bad', label: 'Failed' },
}

const PILL: Record<RunGroup['regions'][number]['state'], string> = {
  done: 'bg-io-accent text-white border-io-accent',
  now: 'bg-io-navy text-white border-io-navy',
  todo: 'bg-io-card text-io-ink-3 border-io-line',
  stopped: 'bg-io-card text-io-ink-3 border-io-line line-through',
  cap: 'bg-io-warn-tint text-io-banner-warn-ink border-io-warn-tint',
  failed: 'bg-io-bad-tint text-io-banner-bad-ink border-io-bad-tint',
}

export default function ResearchRunPage({ view }: Props) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  useLiveKeys([`record:${view.enquiryRef.toLowerCase().replaceAll('/', '_')}.research`], {
    onChange: () => router.refresh(),
    ...(view.live ? { fastMs: 5_000 } : {}),
  })
  const base = { runId: view.runId, enquiryRef: view.enquiryRef }
  const act = (
    label: string,
    fn: () => Promise<{ success: true } | { success: false; error: string }>
  ) =>
    start(async () => {
      const r = await fn()
      if (!r.success) toast({ kind: 'error', title: r.error })
      else toast({ kind: 'success', title: label })
      router.refresh()
    })

  const others = view.groups.filter((g) => g.id !== view.current?.id)
  const candidatesHref = (groupId: string | null) =>
    `/enquiries/${view.enquiryRef}/suppliers/research/${view.runId}${groupId ? `?group=${groupId}` : ''}` as Route

  return (
    <div data-template="T2" data-built="research-run" className="flex min-h-0 flex-1 flex-col">
      <div className="border-io-line bg-io-card border-b px-6 py-3">
        <PageHeader
          crumb={`Enquiries / ${view.enquiryRef} / Suppliers`}
          title={`Finding suppliers · ${view.groups.length} group${view.groups.length === 1 ? '' : 's'}`}
          meta={
            <span className="flex items-center gap-1.5">
              {view.startedLabel}
              {view.startedBy ? (
                <>
                  {' ·'} <Tag kind="count">{view.startedBy}</Tag>
                </>
              ) : null}
            </span>
          }
          actions={
            view.canStop ? (
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => act('Stopping before the next search', () => stopRunAction(base))}
              >
                Stop
              </Button>
            ) : null
          }
        />
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[420px_minmax(0,1fr)] items-start gap-5 overflow-y-auto px-6 py-5">
        <div className="flex min-w-0 flex-col gap-4">
          {view.stopped ? (
            <DiscoveryStates
              state={{
                kind: 'stopped',
                at: view.stopped.at,
                spent: view.stopped.spent,
                kept: view.stopped.kept,
                ...(view.stopped.resumeFrom && view.stopped.resumeLabel
                  ? {
                      resume: {
                        label: view.stopped.resumeLabel,
                        onClick: () =>
                          act('Search resumed', () =>
                            resumeRunAction({
                              ...base,
                              fromRegion: view.stopped!.resumeFrom as never,
                            })
                          ),
                      },
                    }
                  : {}),
              }}
            />
          ) : null}
          {view.cap ? (
            <DiscoveryStates
              state={{
                kind: 'cap_reached',
                ref: view.enquiryRef,
                cap: view.capUsd,
                unfinished: view.cap.unfinished,
                options: [
                  {
                    value: 'extend',
                    title: 'Allow USD 3 more for this enquiry',
                    sub: view.isOwner
                      ? `Finishes ${view.cap.nextRegions.join(', ')} for ${view.cap.unfinishedGroups.join(' and ')}`
                      : 'Only the Owner can allow more',
                    disabled: !view.isOwner,
                    onConfirm: () =>
                      act('USD 3 more allowed', () => extendCapAction({ ...base, reason: null })),
                  },
                  {
                    value: 'stop',
                    title: 'Stop here',
                    sub: `Use the ${view.candidateCount} candidate${view.candidateCount === 1 ? '' : 's'} found`,
                    onConfirm: () => router.push(candidatesHref(view.current?.id ?? null)),
                  },
                ],
              }}
            />
          ) : null}

          {view.current && view.brief ? (
            <section
              aria-labelledby="brief-title"
              className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="io-eyebrow">Brief · {view.current.title.split(' · ')[0]}</span>
                <Chip
                  tone={GROUP_CHIP[view.current.status].tone}
                  label={GROUP_CHIP[view.current.status].label}
                />
              </div>
              <h2 id="brief-title" className="text-io-ink m-0 text-[15px] font-medium">
                {view.current.name}
              </h2>
              <dl className="rounded-io-ctl border-io-line m-0 flex flex-col gap-1.5 border px-3 py-2.5 text-[12.5px]">
                {(
                  [
                    ['Parts', view.brief.parts],
                    ['Spec', view.brief.spec],
                    ['Equivalents', view.brief.equivalents],
                    ['Quantity', view.brief.quantity],
                    ['Deliver to', view.brief.deliverTo],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-io-ink-2 shrink-0">{k}</dt>
                    <dd className="text-io-ink m-0 text-right">{v}</dd>
                  </div>
                ))}
              </dl>
              <span className="io-eyebrow">Regions in order</span>
              <ol aria-label="Regions in order" className="m-0 flex list-none flex-wrap gap-2 p-0">
                {view.current.regions.map((r) => (
                  <li
                    key={r.region}
                    className={`rounded-full border px-3 py-1 text-[12.5px] ${PILL[r.state]}`}
                    aria-current={r.state === 'now' ? 'step' : undefined}
                  >
                    {r.label}
                    {r.state === 'done' ? ' ✓' : r.state === 'now' ? ' · now' : ''}
                  </li>
                ))}
              </ol>
              <p className="text-io-ink-2 m-0 text-[12.5px]">
                Search text: the part spec only. No client name, reference or site.
              </p>
              {view.current.currentSearchText ? (
                <p className="text-io-ink-3 m-0 text-[12px]" aria-label="Last search">
                  “{view.current.currentSearchText}”
                </p>
              ) : null}
            </section>
          ) : null}

          {others.length ? (
            <section
              aria-label="Other groups"
              className="rounded-io-card border-io-line bg-io-card flex flex-col border px-[18px] py-1"
            >
              {others.map((g, i) => (
                <div
                  key={g.id}
                  className={`flex items-center justify-between gap-3 py-3 ${i ? 'border-io-line border-t' : ''}`}
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <Link
                      href={candidatesHref(g.id)}
                      className="text-io-ink hover:text-io-accent io-focus text-[13.5px] font-medium"
                    >
                      {g.title}
                    </Link>
                    <span className="text-io-ink-3 text-[12.5px]">{g.summary}</span>
                  </div>
                  <Chip tone={GROUP_CHIP[g.status].tone} label={GROUP_CHIP[g.status].label} />
                </div>
              ))}
            </section>
          ) : null}

          <section
            aria-labelledby="cost-title"
            className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span id="cost-title" className="io-eyebrow">
                Cost so far
              </span>
              <span className="text-io-ink text-[13px] tabular-nums">
                USD {view.spentUsd} of {view.capUsd}
              </span>
            </div>
            <div
              role="meter"
              aria-label="Research spend against the cap"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(view.capFraction * 100)}
              className="bg-io-fill h-2 w-full overflow-hidden rounded-full"
            >
              <svg
                className="h-full w-full"
                viewBox="0 0 100 2"
                preserveAspectRatio="none"
                aria-hidden
              >
                <rect
                  x="0"
                  y="0"
                  width={Math.round(view.capFraction * 100)}
                  height="2"
                  className="fill-io-accent"
                />
              </svg>
            </div>
            <p className="text-io-ink-3 m-0 text-[12.5px]">
              Stops at the cap and asks before going on.
            </p>
          </section>
        </div>

        <section
          aria-labelledby="candidates-title"
          className="rounded-io-card border-io-line bg-io-card flex min-w-0 flex-col border"
        >
          <div className="border-io-line flex items-center justify-between gap-3 border-b px-[18px] py-3.5">
            <span id="candidates-title" className="io-eyebrow">
              Candidates · {view.candidateCount} so far
            </span>
            <span className="text-io-ink-3 text-[12.5px]">
              {view.live
                ? 'You can leave this page; Review tells you when it’s done'
                : 'The search has ended'}
            </span>
          </div>
          {view.candidates.length === 0 && view.live ? (
            <div className="p-4">
              <DiscoveryStates
                state={{ kind: 'loading', firstRegion: view.current?.regions[0]?.label ?? 'UAE' }}
              />
            </div>
          ) : (
            <table
              className="w-full border-collapse text-[13px]"
              aria-labelledby="candidates-title"
            >
              <thead className="sr-only">
                <tr>
                  <th scope="col">Supplier</th>
                  <th scope="col">Where</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {view.candidates.map((c) => (
                  <tr key={c.id} className="border-io-line border-b">
                    <td className="text-io-ink px-[18px] py-3 font-medium">
                      <Link
                        href={candidatesHref(c.groupId)}
                        className="hover:text-io-accent io-focus"
                      >
                        {c.name}
                      </Link>
                    </td>
                    <td className="text-io-ink-2 w-[130px] py-3">{c.where}</td>
                    <td className="w-[180px] py-3 pr-[18px]">
                      <Chip tone={c.chip.tone} label={c.chip.label} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {view.live && view.candidates.length ? (
            <div aria-hidden className="flex flex-col gap-2 px-[18px] py-3">
              <span className="bg-io-fill h-2.5 w-3/5 rounded" />
              <span className="bg-io-fill h-2.5 w-2/5 rounded" />
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}
