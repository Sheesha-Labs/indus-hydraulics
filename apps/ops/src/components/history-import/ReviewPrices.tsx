'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import { mergeSamePartAction } from '../../app/(console)/history-import/actions/prices'
import { decideImportCandidateAction } from '../../app/(console)/history-import/actions/review'
import type { PriceObs } from '../../data/history-import-review'
import PriceTrend from './PriceTrend'

/**
 * Board 120 · Review price history (S20-T06). The part numbers with the most prices first; the selected part's trend
 * and sources; a "Check decimal" card with the readings as printed and as read (no price field to type into); a "Same
 * part?" card (Merge as equivalent, or Keep separate); a per-set card where the basis is in doubt.
 */
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Dubai',
})

export default function ReviewPrices({
  jobId,
  parts,
  selected,
}: {
  jobId: string
  parts: Array<{
    norm: string
    partNumber: string
    description: string
    count: number
    flagged: boolean
  }>
  selected: { norm: string; partNumber: string; description: string; obs: PriceObs[] } | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const decimal = selected?.obs.find((o) => o.ask.includes('decimal')) ?? null
  const same = selected?.obs.find((o) => o.ask.includes('same_part') && o.lookAlikeOf) ?? null
  const perSet = selected?.obs.find((o) => o.ask.includes('per_set')) ?? null
  const [reading, setReading] = useState<string | null>(decimal?.readings[0]?.value ?? null)
  const [merge, setMerge] = useState(true)
  const act = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn()
      setError(r.success ? null : (r.error ?? 'That did not work.'))
      router.refresh()
    })
  return (
    <div className="grid grid-cols-[220px_1fr_400px] gap-5 px-7 py-5">
      <nav aria-label="Part numbers" className="flex flex-col gap-1">
        {parts.map((p) => (
          <Link
            key={p.norm}
            href={`/history-import/${jobId}/review/prices?part=${encodeURIComponent(p.norm)}`}
            aria-current={p.norm === selected?.norm ? 'page' : undefined}
            className={`io-focus rounded-io-ctl flex items-center justify-between px-2.5 py-1.5 text-[12.5px] ${p.norm === selected?.norm ? 'bg-io-accent-wash text-io-ink' : 'text-io-ink-2'}`}
          >
            <span className="tabular-nums">{p.partNumber}</span>
            <span className="flex items-center gap-1.5 tabular-nums">
              {p.flagged ? <Chip tone="warn" label="Check" /> : null}
              {p.count}
            </span>
          </Link>
        ))}
      </nav>
      {selected ? (
        <div className="flex min-w-0 flex-col gap-4">
          <section
            aria-label="Price trend"
            className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <p className="m-0 flex items-center justify-between text-[13px]">
              <span>
                <span className="text-io-ink text-[15px] font-medium">{selected.partNumber}</span>{' '}
                <span className="text-io-ink-2">
                  {selected.description} ·{' '}
                  {selected.obs.filter((o) => o.kind === 'supplier').length} supplier prices ·{' '}
                  {selected.obs.filter((o) => o.kind === 'indus').length} quoted
                </span>
              </span>
            </p>
            <PriceTrend obs={selected.obs} />
            <p className="text-io-ink-2 m-0 text-[12px]">
              Converted to AED at the rate on each date.
            </p>
          </section>
          <section
            aria-label={`Sources · ${selected.partNumber}`}
            className="border-io-line bg-io-card rounded-io-card border px-4.5 py-4"
          >
            <p className="io-eyebrow m-0 mb-1">Sources · {selected.partNumber}</p>
            <ul className="m-0 flex list-none flex-col p-0 text-[13px]">
              {selected.obs.map((o) => (
                <li
                  key={o.id}
                  className="border-io-line flex items-center justify-between gap-3 border-t py-2.5 first:border-t-0"
                >
                  <span>
                    {o.kind === 'indus' ? 'Indus quoted' : 'Supplier'} · {o.currency} {o.printed}
                    <span className="text-io-ink-2 block text-[12px]">
                      {o.date ? DAY.format(new Date(o.date)) : 'no date'}
                      {o.aed !== null ? ` · AED ${o.aed.toFixed(2)}` : ' · no rate for that day'}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Chip
                      tone={
                        o.confidence === 'sure' ? 'ok' : o.confidence === 'likely' ? 'acc' : 'warn'
                      }
                      label={
                        o.confidence === 'sure'
                          ? 'Sure'
                          : o.confidence === 'likely'
                            ? 'Likely'
                            : 'Check'
                      }
                    />
                    {!o.ask.length ? (
                      <button
                        type="button"
                        className="io-focus text-io-accent text-[12.5px]"
                        disabled={pending}
                        onClick={() =>
                          act(() =>
                            decideImportCandidateAction({
                              jobId,
                              candidateId: o.id,
                              decision: 'accept',
                            })
                          )
                        }
                      >
                        Accept
                      </button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          {error ? (
            <p role="alert" className="text-io-bad m-0 text-[12.5px]">
              {error}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-io-ink-2 m-0 text-[13px]">No prices to review.</p>
      )}
      <aside aria-label="Checks" className="flex flex-col gap-4">
        {decimal ? (
          <section
            aria-label="Check decimal"
            className="border-io-bad bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <div className="flex items-center justify-between">
              <p className="io-eyebrow m-0">Check decimal</p>
              <Chip tone="bad" label="Check" />
            </div>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              The unit price reads {decimal.currency} “{decimal.printed}”
              {decimal.readings.length > 1 ? '; it can be read two ways' : ', about 10× the others'}
              .
            </p>
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="sr-only">How the price reads</legend>
              {(decimal.readings.length
                ? decimal.readings
                : [{ value: decimal.printed, reading: 'as printed' }]
              ).map((r) => (
                <label
                  key={r.value}
                  className={`rounded-io-ctl flex items-start gap-3 border px-3.5 py-3 text-[13px] ${reading === r.value ? 'border-io-accent' : 'border-io-line'}`}
                >
                  <input
                    type="radio"
                    name="reading"
                    className="io-focus accent-io-accent mt-0.5"
                    checked={reading === r.value}
                    onChange={() => setReading(r.value)}
                  />
                  <span>
                    {decimal.currency}{' '}
                    {Number(r.value).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    <span className="text-io-ink-2 block text-[12px]">{r.reading}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div>
              <Button
                variant="secondary"
                disabled={pending || !reading}
                onClick={() =>
                  act(() =>
                    decideImportCandidateAction({
                      jobId,
                      candidateId: decimal.id,
                      decision: 'accept',
                      choice: {
                        value: reading!,
                        ...(decimal.ask.includes('per_set') ? { basis: 'piece' } : {}),
                      },
                    })
                  )
                }
              >
                Use this reading
              </Button>
            </div>
          </section>
        ) : null}
        {same ? (
          <section
            aria-label="Same part"
            className="border-io-warn bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <div className="flex items-center justify-between">
              <p className="io-eyebrow m-0">Same part?</p>
              <Chip tone="acc" label="Likely" />
            </div>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              “{selected?.partNumber}” and “{same.lookAlikeOf}” look like the same part.
            </p>
            {(
              [
                [true, 'Merge as equivalent', `History combined under ${selected?.partNumber}`],
                [false, 'Keep separate', ''],
              ] as const
            ).map(([v, label, sub]) => (
              <label
                key={label}
                className={`rounded-io-ctl flex items-start gap-3 border px-3.5 py-3 text-[13px] ${merge === v ? 'border-io-accent' : 'border-io-line'}`}
              >
                <input
                  type="radio"
                  name="same"
                  className="io-focus accent-io-accent mt-0.5"
                  checked={merge === v}
                  onChange={() => setMerge(v)}
                />
                <span>
                  {label}
                  {sub ? <span className="text-io-ink-2 block text-[12px]">{sub}</span> : null}
                </span>
              </label>
            ))}
            <div>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  act(() =>
                    mergeSamePartAction({
                      jobId,
                      candidateId: same.id,
                      a: selected!.partNumber,
                      b: same.lookAlikeOf!,
                      merge,
                    })
                  )
                }
              >
                Save
              </Button>
            </div>
          </section>
        ) : null}
        {perSet && !decimal ? (
          <section
            aria-label="Per set or per piece"
            className="border-io-warn bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <p className="io-eyebrow m-0">Per set or per piece?</p>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              “{perSet.printed}” is on a line sold by the set; the others are per piece.
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  act(() =>
                    decideImportCandidateAction({
                      jobId,
                      candidateId: perSet.id,
                      decision: 'accept',
                      choice: { basis: 'set', perSet: 1 },
                    })
                  )
                }
              >
                Price is per set
              </Button>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  act(() =>
                    decideImportCandidateAction({
                      jobId,
                      candidateId: perSet.id,
                      decision: 'accept',
                      choice: { basis: 'piece' },
                    })
                  )
                }
              >
                Price is per piece
              </Button>
            </div>
          </section>
        ) : null}
      </aside>
    </div>
  )
}
