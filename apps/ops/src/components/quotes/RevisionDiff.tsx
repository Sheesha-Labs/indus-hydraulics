'use client'

import { Button } from '@indus/ops-ui/controls'
import { Banner, Chip } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  keepV1PricesAction,
  rebuildFromV2Action,
} from '../../app/(console)/enquiries/[ref]/compare/actions/quotes'
import type { RevisionView } from '../../data/quotes'

/**
 * Board 145 · Revised supplier quote (S15-T06): v2 against v1, field by field with the change computed in code;
 * the effect on Compare, on quotation drafts built on v1 (flagged "supplier revised", prices unchanged until
 * rebuilt) and the FX relock at v2's capture. Rebuild or Keep v1 prices is the Owner's explicit decision.
 */
export default function RevisionDiff({ view, isOwner }: { view: RevisionView; isOwner: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [keeping, setKeeping] = useState(false)
  const [reason, setReason] = useState('')
  const drafts = view.quotations.filter((q) => q.status === 'draft')
  const run = (p: Promise<{ success: boolean; error?: string }>, ok: string) =>
    start(async () => {
      const r = await p
      if (r.success) {
        setError(null)
        setDone(ok)
        router.refresh()
      } else setError(r.error ?? 'Not done')
    })
  return (
    <div data-built="quote-revision" className="flex min-h-0 flex-1 flex-col">
      <header className="border-io-line bg-io-card flex items-center justify-between gap-4 border-b px-7 py-3.5">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="text-io-ink-3 text-[11.5px]">
            <Link
              href={`/enquiries/${view.enquiryRef}/compare` as Route}
              className="hover:text-io-ink io-focus"
            >
              {view.enquiryRef} / Compare
            </Link>{' '}
            / {view.supplier}
          </nav>
          <h1 className="text-io-ink m-0 text-[18px] font-medium">{view.title}</h1>
        </div>
        <span className="flex items-center gap-2">
          <Link
            href={`/enquiries/${view.enquiryRef}/compare/quotes/${view.v1Id}` as Route}
            className="io-focus rounded-io-pill"
          >
            <Chip tone="n" label="v1 Superseded" />
          </Link>
          <Chip tone="ok" label="v2 Current" />
        </span>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_420px] items-start gap-5 overflow-auto px-7 py-5">
        <section
          aria-labelledby="changes-h"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2
              id="changes-h"
              className="text-io-ink-3 m-0 text-[10.5px] font-medium tracking-[0.08em] uppercase"
            >
              Changes v1 → v2
            </h2>
            <span className="text-io-ink-3 text-[12px]">{view.dates}</span>
          </div>
          <table className="border-io-line rounded-io-ctl w-full border-separate border-spacing-0 overflow-hidden border text-[12.5px]">
            <thead>
              <tr className="text-io-ink-3 text-left text-[10.5px] tracking-[0.08em] uppercase">
                {['#', 'Field', 'v1', 'v2', 'Δ'].map((h) => (
                  <th
                    key={h}
                    scope="col"
                    className="border-io-line border-b px-3.5 py-2.5 font-medium"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r, i) => (
                <tr key={i}>
                  <td className="border-io-line text-io-ink-3 border-b px-3.5 py-2.5 tabular-nums">
                    {r.no}
                  </td>
                  <td className="border-io-line text-io-ink border-b px-3.5 py-2.5">{r.field}</td>
                  <td className="border-io-line text-io-ink-3 border-b px-3.5 py-2.5 tabular-nums line-through">
                    {r.v1}
                  </td>
                  <td className="border-io-line text-io-ink border-b px-3.5 py-2.5 tabular-nums">
                    {r.v2}
                  </td>
                  <td className="border-io-line text-io-accent border-b px-3.5 py-2.5 tabular-nums">
                    {r.delta}
                  </td>
                </tr>
              ))}
              {!view.rows.length ? (
                <tr>
                  <td colSpan={5} className="text-io-ink-3 px-3.5 py-3">
                    Nothing changed between v1 and v2.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          <p className="text-io-ink-3 m-0 text-[12px]">
            Each v2 value is highlighted in the v2 source; v1 stays readable from the thread.
          </p>
        </section>
        <div className="flex flex-col gap-4">
          <section
            aria-labelledby="effect-h"
            className="border-io-line bg-io-card rounded-io-card flex flex-col border px-4.5 py-4"
          >
            <h2
              id="effect-h"
              className="text-io-ink-3 m-0 mb-1 text-[10.5px] font-medium tracking-[0.08em] uppercase"
            >
              Effect
            </h2>
            <ul className="m-0 flex list-none flex-col p-0 text-[13px]">
              <li className="border-io-line flex gap-2.5 border-b py-3">
                <span
                  aria-hidden
                  className="bg-io-ok-tint text-io-ok rounded-io-pill mt-0.5 inline-flex size-4 flex-none items-center justify-center text-[10px]"
                >
                  ✓
                </span>
                <span className="flex flex-col">
                  <span className="text-io-ink">Compare will use v2</span>
                  <span className="text-io-ink-3 text-[12px]">
                    {view.selections
                      ? `${view.selections} selection${view.selections === 1 ? '' : 's'} built on v1`
                      : 'The re-ranking arrives with Compare (S16)'}
                  </span>
                </span>
              </li>
              {drafts.length ? (
                drafts.map((q) => (
                  <li key={q.id} className="border-io-line flex gap-2.5 border-b py-3">
                    <span
                      aria-hidden
                      className="bg-io-warn-tint text-io-warn rounded-io-pill mt-0.5 inline-flex size-4 flex-none items-center justify-center text-[10px]"
                    >
                      !
                    </span>
                    <span className="flex flex-col">
                      <span className="text-io-ink">Quotation {q.label} built on v1</span>
                      <span className="text-io-ink-3 text-[12px]">
                        {q.flagged
                          ? 'Flagged “supplier revised”; prices not changed until you rebuild'
                          : 'Rebuilt on v2; reprice before sending'}
                      </span>
                    </span>
                  </li>
                ))
              ) : (
                <li className="border-io-line text-io-ink-3 border-b py-3 text-[12.5px]">
                  No quotation draft is built on v1.
                </li>
              )}
              <li className="flex gap-2.5 py-3">
                <span
                  aria-hidden
                  className="bg-io-fill text-io-ink-3 rounded-io-pill mt-0.5 inline-flex size-4 flex-none items-center justify-center text-[10px]"
                >
                  –
                </span>
                <span className="flex flex-col">
                  <span className="text-io-ink">FX relocked at v2 capture</span>
                  <span className="text-io-ink-3 text-[12px]">
                    {view.fx ?? 'No rate locked yet'}
                  </span>
                </span>
              </li>
            </ul>
          </section>
          {error ? (
            <Banner tone="bad" className="px-3 py-2.5 text-[12.5px]">
              {error}
            </Banner>
          ) : null}
          {done ? <p className="text-io-ok m-0 text-[12.5px]">{done}</p> : null}
          {isOwner ? (
            keeping ? (
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-[12px]">
                  <span className="text-io-ink-3">Why keep v1’s prices?</span>
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-9 border px-2.5 text-[13px]"
                  />
                </label>
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    disabled={pending || reason.trim().length < 5}
                    onClick={() =>
                      run(
                        keepV1PricesAction({
                          quoteId: view.quoteId,
                          reason,
                          enquiryRef: view.enquiryRef,
                        }),
                        'v1 prices kept; the flags are cleared.'
                      )
                    }
                  >
                    Keep v1 prices
                  </Button>
                  <Button variant="ghost" onClick={() => setKeeping(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button
                  variant="primary"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await rebuildFromV2Action({
                        quoteId: view.quoteId,
                        enquiryRef: view.enquiryRef,
                      })
                      if (!r.success) return setError(r.error)
                      setError(null)
                      setDone(
                        r.data.selections + r.data.quotationLines
                          ? `Rebuilt on v2: ${r.data.selections} selection${r.data.selections === 1 ? '' : 's'}, ${r.data.quotationLines} quotation line${r.data.quotationLines === 1 ? '' : 's'} marked for repricing.`
                          : 'Nothing was built on v1; Compare uses v2.'
                      )
                      router.refresh()
                    })
                  }
                >
                  Rebuild quotation lines
                </Button>
                <Button variant="secondary" onClick={() => setKeeping(true)}>
                  Keep v1 prices
                </Button>
              </div>
            )
          ) : null}
        </div>
      </div>
    </div>
  )
}
