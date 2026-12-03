'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Banner } from '@indus/ops-ui/status'
import {
  pauseImportAction,
  resumeImportAction,
} from '../../app/(console)/history-import/actions/progress'
import type { ImportProgressData } from '../../data/history-import'
import { useLiveKeys, type LiveKey } from '../../lib/live-keys'
import LiveCounters from './LiveCounters'
import SourceErrors from './SourceErrors'
import StageList from './StageList'

/**
 * Board 117 · Import progress (S20-T04). Follows the job's live key (30 s while the tab is visible, nothing while it
 * is hidden) and refreshes on change. The finish time comes from measured throughput (none for the first ten
 * minutes: "Working out the time…"). Pause stops after the current page; Resume picks up at the same place.
 */
const TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function PauseButton({ p }: { p: ImportProgressData }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  if (p.status !== 'running' && p.status !== 'paused') return null
  const paused = p.status === 'paused'
  return (
    <Button
      variant="secondary"
      disabled={pending || (paused && p.pausedReason === 'budget')}
      onClick={() =>
        start(async () => {
          await (paused ? resumeImportAction({ jobId: p.id }) : pauseImportAction({ jobId: p.id }))
          router.refresh()
        })
      }
    >
      {paused ? 'Resume' : 'Pause'}
    </Button>
  )
}

export default function ImportProgress({ p }: { p: ImportProgressData }) {
  const router = useRouter()
  useLiveKeys([p.liveKey as LiveKey], { onChange: () => router.refresh() })
  const fmt = (n: number) =>
    n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const banner =
    p.status === 'paused' && p.pausedReason === 'budget' ? (
      <Banner tone="warn" title="Paused: the one-time budget is used.">
        Raise it in Settings › Data or stop here and review what was found.
      </Banner>
    ) : p.status === 'paused' && p.pausedReason === 'mailbox' ? (
      <Banner
        tone="warn"
        title="A mailbox is disconnected."
        actions={
          <Link className="io-focus underline" href="/settings/mailboxes">
            Settings › Mailboxes
          </Link>
        }
      >
        The import resumes from the same thread once it is reconnected.
      </Banner>
    ) : p.status === 'paused' ? (
      <Banner tone="info" title="Paused.">
        Stops after the current thread; resume picks up at the same thread; nothing is read twice.
      </Banner>
    ) : p.stages.some((s) => s.key === 'matching_zoho' && s.status === 'paused') ? (
      <Banner
        tone="warn"
        title="Zoho is not reachable."
        actions={
          <Link className="io-focus underline" href="/settings/integrations">
            Reconnect Zoho
          </Link>
        }
      >
        Mail and the old admin carry on; Matching Zoho waits.
      </Banner>
    ) : p.status === 'reviewing' || p.status === 'finished' ? (
      <Banner
        tone="ok"
        title="Ready to review."
        actions={
          <Link className="io-focus underline" href={`/history-import/${p.id}/review/companies`}>
            Review companies
          </Link>
        }
      >
        Companies first, then enquiries and quotations, then prices.
      </Banner>
    ) : null
  return (
    <div
      data-built="history-import-progress"
      className="grid grid-cols-[1fr_420px] gap-5 px-7 py-6"
    >
      <div className="flex min-w-0 flex-col gap-4">
        {banner}
        <StageList stages={p.stages} />
        <LiveCounters c={p.counters} />
        <SourceErrors jobId={p.id} errors={p.errors} />
      </div>
      <aside aria-label="About this import" className="flex flex-col gap-4">
        <section
          aria-label="You can leave"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
        >
          <p className="io-eyebrow m-0">You can leave</p>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            The import carries on in the background. Today shows a row:
          </p>
          <p className="border-io-line rounded-io-ctl m-0 flex items-center justify-between border px-3 py-2.5 text-[13px]">
            History import {p.percent}%
            <Link className="io-focus text-io-accent" href="/today">
              Open
            </Link>
          </p>
        </section>
        <section
          aria-label="Pause"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-2 border px-4.5 py-4"
        >
          <p className="io-eyebrow m-0">Pause</p>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            Stops after the current thread. Resume picks up at the same thread; nothing is read
            twice.
          </p>
        </section>
        <section
          aria-label="Spent so far"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
        >
          <p className="io-eyebrow m-0">Spent so far</p>
          <dl className="bg-io-fill rounded-io-ctl m-0 flex flex-col gap-2.5 px-3 py-3 text-[12px]">
            <div className="flex justify-between">
              <dt>AI reading</dt>
              <dd className="m-0 tabular-nums">
                USD {fmt(p.spentUsd)} of about {Math.round(p.budgetUsd)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>Started</dt>
              <dd className="m-0 tabular-nums">
                {p.startedAt
                  ? `${TIME.format(new Date(p.startedAt))}${p.startedBy ? ` · by ${p.startedBy}` : ''}`
                  : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>Expected finish</dt>
              <dd className="m-0 tabular-nums">
                {p.workingOutTime || (p.status === 'running' && !p.finishAt)
                  ? 'Working out the time…'
                  : p.finishAt
                    ? `about ${TIME.format(new Date(p.finishAt))}`
                    : p.status === 'paused'
                      ? 'Paused'
                      : 'Done'}
              </dd>
            </div>
          </dl>
        </section>
      </aside>
    </div>
  )
}
