'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useState, useTransition, type FormEvent } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Field } from '@indus/ops-ui/form'
import { Banner } from '@indus/ops-ui/status'
import { askBetterPriceAction } from '../../app/(console)/enquiries/[ref]/compare/actions/ask-better-price'
import type { PriceAskView } from '../../data/compare'

/**
 * "Ask for better price" beside the grid (S16-T06): the quote's lines to ask about and an optional target in
 * Indus's own words; the draft goes to Review (Draft and ask) in the supplier's thread from purchase@.
 */
export default function AskPricePanel({
  enquiryRef,
  a,
  closeHref,
}: {
  enquiryRef: string
  a: PriceAskView
  closeHref: string
}) {
  const [pending, start] = useTransition()
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const lineIds = f.getAll('line').map(String)
    start(async () => {
      const r = await askBetterPriceAction({
        enquiryRef,
        quoteId: a.quoteId,
        lineIds,
        target: String(f.get('target') ?? ''),
      })
      if (r.success) {
        setError(null)
        setDone(
          r.data.queued
            ? 'Drafted: the ask waits in Review for approval.'
            : 'Saved, but the draft could not be queued now; try again shortly.'
        )
      } else setError(r.error)
    })
  }
  return (
    <section
      aria-label={`Ask ${a.supplier} for a better price`}
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border px-[18px] py-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase">
            Ask for a better price
          </span>
          <h2 className="text-io-ink m-0 text-[16px] font-medium">{a.supplier}</h2>
        </div>
        <Link
          href={closeHref as Route}
          scroll={false}
          className="text-io-ink-3 hover:text-io-ink io-focus text-[12px]"
        >
          Close
        </Link>
      </div>
      {a.why ? <p className="text-io-ink-2 m-0 text-[12.5px]">{a.why}</p> : null}
      <form onSubmit={submit} className="flex flex-col gap-3">
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="text-io-ink-2 mb-1 text-[12px]">Lines to ask about</legend>
          {a.lines.map((l) => (
            <label key={l.id} className="text-io-ink flex items-start gap-2 text-[12.5px]">
              <input
                type="checkbox"
                name="line"
                value={l.id}
                defaultChecked
                className="io-focus mt-0.5"
                disabled={!a.canAsk}
              />
              <span>
                {l.text}
                {l.landed ? <span className="text-io-ink-3"> · landed {l.landed}</span> : null}
              </span>
            </label>
          ))}
        </fieldset>
        <Field
          type="text"
          label="Target (optional, in your words)"
          name="target"
          placeholder="We need to be nearer EUR 1,550 per unit"
        />
        {error ? (
          <Banner tone="bad" className="px-3 py-2 text-[12px]">
            {error}
          </Banner>
        ) : null}
        {done ? <p className="text-io-ok m-0 text-[12.5px]">{done}</p> : null}
        <Button
          type="submit"
          variant="secondary"
          disabled={pending || !a.canAsk}
          className="self-start"
        >
          Draft the ask
        </Button>
      </form>
    </section>
  )
}
