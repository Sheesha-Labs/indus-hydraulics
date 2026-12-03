'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useEffect, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Check } from '@indus/ops-ui/status'
import {
  rerunImportAction,
  summaryOpenedAction,
} from '../../app/(console)/history-import/actions/summary'
import type { ImportSummary as Summary } from '../../server/import/summary'
import UndoImportDialog from './UndoImportDialog'

/**
 * Board 121 · Import summary (S20-T06): what the Assistant now knows; created, skipped and still to review (deep
 * links); the cost; the states; Run again; and, for the Owner, Undo import….
 */
const n = (v: number) => v.toLocaleString('en-US')

function Box({ title, rows }: { title: string; rows: Array<[string, string | number]> }) {
  return (
    <section
      aria-label={title}
      className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
    >
      <p className="io-eyebrow m-0">{title}</p>
      <dl className="bg-io-fill rounded-io-ctl m-0 flex flex-col gap-2 px-3 py-3 text-[12px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt>{k}</dt>
            <dd className="m-0 tabular-nums">{typeof v === 'number' ? n(v) : v}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default function ImportSummary({ s, isOwner }: { s: Summary; isOwner: boolean }) {
  const [pending, start] = useTransition()
  useEffect(() => {
    if (s.job.status === 'reviewing') void summaryOpenedAction({ jobId: s.job.id })
  }, [s.job.id, s.job.status])
  const base = `/history-import/${s.job.id}/review`
  return (
    <div data-built="history-import-summary" className="grid grid-cols-[1fr_440px] gap-5 px-7 py-6">
      <div className="flex min-w-0 flex-col gap-4">
        <p className="border-io-line bg-io-accent-wash rounded-io-card m-0 border px-4.5 py-4 text-[17px] leading-[1.5]">
          The Assistant now knows{' '}
          <strong className="font-medium">{n(s.created.suppliers)} suppliers</strong> and{' '}
          <strong className="font-medium">{n(s.created.parts)} part numbers</strong>. Supplier
          suggestions and price checks will use this from now on.
        </p>
        <div className="grid grid-cols-3 gap-4">
          <Box
            title="Created"
            rows={[
              ['Clients', s.created.clients],
              ['Suppliers', s.created.suppliers],
              ['Enquiries', s.created.enquiries],
              ['Quotations', s.created.quotations],
              ['Prices', s.created.prices],
              ['Orders · invoices', `${n(s.created.orders)} · ${n(s.created.invoices)}`],
            ]}
          />
          <Box
            title="Skipped"
            rows={[
              ['Newsletters, banks', `${n(s.skipped.senders)} threads`],
              ['Never import', `${n(s.skipped.neverImport)} addresses`],
              ['Not a company', s.skipped.notACompany],
              ['Duplicates', s.skipped.duplicates],
            ]}
          />
          <section
            aria-label="Still to review"
            className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <p className="io-eyebrow m-0">Still to review</p>
            {(
              [
                ['Companies', s.toReview.companies, 'companies'],
                ['Enquiries', s.toReview.enquiries, 'enquiries'],
                ['Prices', s.toReview.prices, 'prices'],
              ] as const
            ).map(([label, v, tab]) => (
              <p key={tab} className="m-0 flex justify-between text-[13px]">
                {label}
                <Link
                  className="io-focus text-io-accent tabular-nums"
                  href={`${base}/${tab}` as Route}
                >
                  {n(v)} ↗
                </Link>
              </p>
            ))}
          </section>
        </div>
        <section
          aria-label="States"
          className="border-io-line bg-io-card rounded-io-card grid grid-cols-2 gap-x-6 border px-4.5 py-4"
        >
          <p className="io-eyebrow col-span-2 m-0 mb-1">States</p>
          {[
            [
              s.states.zohoWaited ? 'bad' : 'n',
              'Zoho connection failed',
              s.states.zohoWaited
                ? 'Mail import continued; the Zoho stage waited for Reconnect.'
                : 'Did not happen in this import.',
            ],
            [
              'n',
              'Mailbox disconnected mid-import',
              'Resumes from the thread where it stopped once reconnected.',
            ],
            [
              s.states.partial ? 'warn' : 'n',
              'Partial import',
              s.states.partial
                ? `Stopped at ${s.states.percent}%; what was found is reviewable now.`
                : 'Every stage finished.',
            ],
            [
              'n',
              'Third mailbox later',
              'Adding a mailbox later adds records; it never duplicates them.',
            ],
          ].map(([mark, title, text]) => (
            <div key={title} className="border-io-line flex gap-2.5 border-t py-3">
              <Check mark={mark as 'bad' | 'warn' | 'n'} label={title!} className="mt-0.5" />
              <div>
                <p className="text-io-ink m-0 text-[13px]">{title}</p>
                <p className="text-io-ink-2 m-0 text-[12px]">{text}</p>
              </div>
            </div>
          ))}
        </section>
      </div>
      <aside aria-label="After the import" className="flex flex-col gap-4">
        <section
          aria-label="Re-run"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
        >
          <p className="io-eyebrow m-0">Re-run</p>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            Reads only mail and Zoho records newer than the last run. Earlier decisions (merges,
            skips) are kept.
          </p>
          <div>
            <Button
              variant="primary"
              disabled={pending || s.job.status === 'undone'}
              onClick={() => start(async () => void (await rerunImportAction({ jobId: s.job.id })))}
            >
              Run again
            </Button>
          </div>
        </section>
        <section
          aria-label="Cost"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-1 border px-4.5 py-4 text-[12.5px]"
        >
          <p className="io-eyebrow m-0 mb-1">Cost</p>
          <p className="m-0 tabular-nums">
            USD {s.cost.usd.toFixed(2)} of USD {s.cost.budget.toFixed(0)} one-time budget
          </p>
          <p className="text-io-ink-2 m-0">
            Read: {s.job.monthsBack} months · {s.job.sources.length} sources
          </p>
        </section>
        {isOwner && s.job.status !== 'undone' ? (
          <section
            aria-label="Undo this import"
            className="border-io-bad bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <p className="io-eyebrow m-0">Undo this import</p>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              Removes the records created by this import that nobody has touched since.{' '}
              {n(s.undo.kept)} records were edited or used in new work and stay. Nothing in Gmail or
              Zoho changes.
            </p>
            <div>
              <UndoImportDialog jobId={s.job.id} removable={s.undo.removable} kept={s.undo.kept} />
            </div>
          </section>
        ) : null}
      </aside>
    </div>
  )
}
