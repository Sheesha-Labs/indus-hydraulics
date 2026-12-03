'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Chip, Tag } from '@indus/ops-ui/status'
import {
  decideImportCandidateAction,
  setImportedEnquiryStatusAction,
  unlinkImportedQuotationAction,
} from '../../app/(console)/history-import/actions/review'
import type { EnquiryRow } from '../../data/history-import-review'

/**
 * Board 119 · Review enquiries and quotations (S20-T05). The table (client · ref, date, lines, quotation, sources,
 * PO, status); the selected row's panel with its evidence and Accept · Fix status · Unlink quotation · Skip; the "No
 * matching email thread" card for an orphan quotation: keep it as a quotation without an enquiry, or skip.
 */
const STATUS: Record<string, { label: string; tone: 'ok' | 'bad' | 'warn' | 'acc' | 'n' }> = {
  won: { label: 'Won', tone: 'ok' },
  lost: { label: 'Lost', tone: 'n' },
  no_reply: { label: 'No reply', tone: 'n' },
  quoted: { label: 'Quoted', tone: 'acc' },
  open: { label: 'Open', tone: 'n' },
  no_thread: { label: 'No thread', tone: 'warn' },
  sent: { label: 'Quoted', tone: 'acc' },
}
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Dubai',
})

export default function ReviewEnquiries({ jobId, rows }: { jobId: string; rows: EnquiryRow[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [selected, setSelected] = useState<string | null>(
    rows.find((r) => r.entity === 'enquiry')?.id ?? null
  )
  const [error, setError] = useState<string | null>(null)
  const [orphanChoice, setOrphanChoice] = useState<'keep' | 'skip'>('keep')
  const act = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn()
      setError(r.success ? null : (r.error ?? 'That did not work.'))
      router.refresh()
    })
  const sel = rows.find((r) => r.id === selected) ?? null
  const orphan = rows.find((r) => r.status === 'no_thread') ?? null
  return (
    <div className="grid grid-cols-[1fr_360px] gap-5 px-7 py-5">
      <div className="flex min-w-0 flex-col gap-4">
        <table className="border-io-line bg-io-card rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
          <thead>
            <tr className="io-eyebrow text-left">
              {['Client · ref', 'Date', 'Lines', 'Quotation', 'Sources', 'PO', 'Status'].map(
                (h) => (
                  <th key={h} scope="col" className="px-3 py-3 font-normal first:pl-4.5">
                    {h}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                aria-selected={r.id === selected}
                onClick={() => setSelected(r.id)}
                className={`cursor-pointer ${r.id === selected ? 'bg-io-accent-wash' : r.status === 'no_thread' ? 'bg-io-flag-row' : ''}`}
              >
                <td className="border-io-line border-t py-3 pr-3 pl-4.5">
                  <button
                    type="button"
                    className="io-focus text-io-ink text-left text-[13px]"
                    onClick={() => setSelected(r.id)}
                  >
                    {r.client || r.ref ? [r.client, r.ref].filter(Boolean).join(' · ') : '—'}
                  </button>
                </td>
                <td className="border-io-line border-t px-3 tabular-nums">
                  {r.date ? DAY.format(new Date(r.date)) : '—'}
                </td>
                <td className="border-io-line border-t px-3 tabular-nums">{r.lines ?? '—'}</td>
                <td className="border-io-line border-t px-3 tabular-nums">{r.quotation ?? '—'}</td>
                <td className="border-io-line border-t px-3">
                  <span className="flex flex-wrap gap-1">
                    {r.sources.map((s) => (
                      <Tag key={s} kind="ref">
                        {s}
                      </Tag>
                    ))}
                  </span>
                </td>
                <td className="border-io-line border-t px-3">
                  {r.po ? <Chip tone="ok" label="PO seen" /> : '—'}
                </td>
                <td className="border-io-line border-t px-3">
                  <Chip
                    tone={STATUS[r.status]?.tone ?? 'n'}
                    label={STATUS[r.status]?.label ?? r.status}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {orphan ? (
          <section
            aria-label="No matching email thread"
            className="border-io-warn bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <div className="flex items-center justify-between">
              <p className="io-eyebrow m-0">No matching email thread</p>
              <Chip tone="warn" label="Check" />
            </div>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              {orphan.sources[0]} {orphan.quotation} has no thread in sales@ or the old admin.
            </p>
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="sr-only">What to do with it</legend>
              {(
                [
                  [
                    'keep',
                    'Keep as a quotation without an enquiry',
                    'Shows in Quotations; price history still learns from it',
                  ],
                  ['skip', 'Skip', ''],
                ] as const
              ).map(([v, label, sub]) => (
                <label
                  key={v}
                  className={`rounded-io-ctl flex items-start gap-3 border px-3.5 py-3 text-[13px] ${orphanChoice === v ? 'border-io-accent' : 'border-io-line'}`}
                >
                  <input
                    type="radio"
                    name="orphan"
                    className="io-focus accent-io-accent mt-0.5"
                    checked={orphanChoice === v}
                    onChange={() => setOrphanChoice(v)}
                  />
                  <span>
                    {label}
                    {sub ? <span className="text-io-ink-2 block text-[12px]">{sub}</span> : null}
                  </span>
                </label>
              ))}
            </fieldset>
            <div>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  act(() =>
                    decideImportCandidateAction({
                      jobId,
                      candidateId: orphan.id,
                      decision: orphanChoice === 'skip' ? 'skip' : 'accept',
                      ...(orphanChoice === 'keep' ? { choice: { orphan: true } } : {}),
                    })
                  )
                }
              >
                Save
              </Button>
            </div>
          </section>
        ) : null}
        {error ? (
          <p role="alert" className="text-io-bad m-0 text-[12.5px]">
            {error}
          </p>
        ) : null}
      </div>
      {sel ? (
        <aside
          aria-label="Selected record"
          className="border-io-line bg-io-card rounded-io-card flex h-fit flex-col gap-3 border px-4.5 py-4"
        >
          <p className="io-eyebrow m-0 flex items-center justify-between gap-2">
            <span>
              {[sel.ref ?? sel.client ?? 'Record', sel.date ? DAY.format(new Date(sel.date)) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="flex gap-1">
              {sel.sources.map((s) => (
                <Tag key={s} kind="ref">
                  {s}
                </Tag>
              ))}
            </span>
          </p>
          {sel.sources.length > 1 ? (
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              One enquiry seen in {sel.sources.length} places, merged into one row.
            </p>
          ) : null}
          <ul className="m-0 flex list-none flex-col p-0 text-[13px]">
            {sel.threadId ? (
              <li className="border-io-line border-t py-2.5 first:border-t-0">
                Thread · {sel.messages ?? '?'} messages
              </li>
            ) : null}
            {sel.lines ? (
              <li className="border-io-line border-t py-2.5 first:border-t-0">
                {sel.lines} lines extracted
              </li>
            ) : null}
            {sel.quotation ? (
              <li className="border-io-line border-t py-2.5 first:border-t-0">{sel.quotation}</li>
            ) : null}
          </ul>
          {sel.entity === 'enquiry' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  act(() =>
                    decideImportCandidateAction({ jobId, candidateId: sel.id, decision: 'accept' })
                  )
                }
              >
                Accept
              </Button>
              <label className="flex items-center gap-1.5 text-[12.5px]">
                <span className="sr-only">Fix status</span>
                <select
                  aria-label="Fix status"
                  className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-9 border px-2"
                  value=""
                  onChange={(e) =>
                    e.target.value &&
                    act(() =>
                      setImportedEnquiryStatusAction({
                        jobId,
                        candidateId: sel.id,
                        status: e.target.value as 'won',
                      })
                    )
                  }
                >
                  <option value="">Fix status</option>
                  {(['won', 'lost', 'no_reply', 'quoted', 'open'] as const).map((s) => (
                    <option key={s} value={s}>
                      {STATUS[s]!.label}
                    </option>
                  ))}
                </select>
              </label>
              {sel.quotation ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    act(() => unlinkImportedQuotationAction({ jobId, candidateId: sel.id }))
                  }
                >
                  Unlink quotation
                </Button>
              ) : null}
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  act(() =>
                    decideImportCandidateAction({ jobId, candidateId: sel.id, decision: 'skip' })
                  )
                }
              >
                Skip
              </Button>
            </div>
          ) : null}
        </aside>
      ) : (
        <div />
      )}
    </div>
  )
}
