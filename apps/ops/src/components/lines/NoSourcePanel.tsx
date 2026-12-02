'use client'

import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Field } from '@indus/ops-ui/form'
import { cn } from '@indus/ops-ui/lib/cn'
import { Banner, Chip } from '@indus/ops-ui/status'
import { applyWayOutAction } from '../../app/(console)/enquiries/[ref]/lines/actions/no-source'
import type { NoSourcePanelView } from '../../data/lines'

/**
 * Board 169's way out for a line with no source (S16-T05): the suppliers asked and what came of it, what research
 * found, and five ways out. Asking the client and the two research routes are anyone's; Not quoted and Regret are
 * the Owner's (they change what the client sees).
 */
type Option = 'ask_client' | 'widen' | 'research' | 'not_quoted' | 'regret'

const CARD = 'bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border px-[18px] py-4'
const EYEBROW = 'text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase'

export default function NoSourcePanel({
  enquiryRef,
  p,
  isOwner,
}: {
  enquiryRef: string
  p: NoSourcePanelView
  isOwner: boolean
}) {
  const router = useRouter()
  const [choice, setChoice] = useState<Option>(p.suggestAskClient ? 'ask_client' : 'widen')
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const options: {
    key: Option
    title: string
    body: string
    ownerOnly?: boolean
    suggested?: boolean
  }[] = [
    {
      key: 'ask_client',
      title: 'Ask the client for a drawing or nameplate photo',
      body: `A maker can build or match it from a drawing or a measured sample. The question goes in the client’s thread; only line ${p.no} waits.`,
      suggested: p.suggestAskClient,
    },
    {
      key: 'widen',
      title: 'Widen to equivalents',
      body: 'Look for items built to the same dimensions. Quoted as “equivalent”, which the client must accept.',
    },
    {
      key: 'research',
      title: 'Research a new supplier',
      body: 'Run supplier research for this line’s group.',
    },
    {
      key: 'not_quoted',
      title: 'Quote as Not quoted',
      body: `Line ${p.no} prints “Not quoted” with the reason on the quotation.`,
      ownerOnly: true,
    },
    {
      key: 'regret',
      title: 'Regret the line',
      body: 'A line regret to the client, drafted for you to approve.',
      ownerOnly: true,
    },
  ]
  function go(reason: string) {
    if (choice === 'widen' || choice === 'research') {
      if (p.researchHref) router.push(p.researchHref as Route)
      return
    }
    start(async () => {
      const r = await applyWayOutAction({
        enquiryRef,
        lineId: p.lineId,
        option: choice,
        ...(choice === 'not_quoted' ? { reason } : {}),
      })
      if (r.success) {
        setError(null)
        setNote(choice === 'not_quoted' ? null : 'Drafted: it waits in Review for your approval.')
        router.refresh()
      } else setError(r.error)
    })
  }
  return (
    <div data-part="no-source" className="flex flex-col gap-4">
      <section aria-label={`Line ${p.no} · no source found`} className={CARD}>
        <div className="flex items-center justify-between gap-2">
          <span className={EYEBROW}>Line {p.no} · no source found</span>
          <Chip tone="bad" label={`${p.asked} asked · ${p.quoted} quoted`} />
        </div>
        <h2 className="text-io-ink m-0 text-[16px] font-medium">{p.title}</h2>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {p.outcomes.map((o) => (
            <li
              key={o.supplier}
              className="border-io-line-2 flex flex-col gap-0.5 border-b pb-3 text-[12.5px] last:border-0 last:pb-0"
            >
              <span className="text-io-ink">{o.supplier}</span>
              <span className={o.tone === 'warn' ? 'text-io-warn' : 'text-io-ink-2'}>{o.text}</span>
            </li>
          ))}
          {p.research ? (
            <li className="flex flex-col gap-0.5 text-[12.5px]">
              <span className="text-io-ink">{p.research.text}</span>
            </li>
          ) : null}
        </ul>
      </section>
      <section aria-label="Way out" className={CARD}>
        <span className={EYEBROW}>Way out</span>
        <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
          <legend className="sr-only">Choose a way out for line {p.no}</legend>
          {options.map((o) => {
            const disabled =
              (o.ownerOnly && !isOwner) ||
              ((o.key === 'widen' || o.key === 'research') && !p.researchHref)
            return (
              <label
                key={o.key}
                className={cn(
                  'rounded-io-card flex cursor-pointer gap-2.5 border px-3.5 py-3',
                  choice === o.key ? 'border-io-accent ring-io-accent ring-1' : 'border-io-line',
                  disabled && 'cursor-not-allowed opacity-60'
                )}
              >
                <input
                  type="radio"
                  name="way-out"
                  value={o.key}
                  checked={choice === o.key}
                  disabled={disabled}
                  onChange={() => setChoice(o.key)}
                  className="io-focus mt-0.5"
                />
                <span className="flex flex-col gap-1 text-[12.5px]">
                  <span className="text-io-ink font-medium">{o.title}</span>
                  {o.suggested ? <Chip tone="acc" label="Suggested · Likely" /> : null}
                  <span className="text-io-ink-2">{o.body}</span>
                </span>
              </label>
            )
          })}
        </fieldset>
        {choice === 'not_quoted' ? (
          <Field
            type="text"
            label="Reason the quotation prints"
            name="reason"
            required
            defaultValue="no source available"
          />
        ) : null}
        {error ? (
          <Banner tone="bad" className="px-3 py-2 text-[12px]">
            {error}
          </Banner>
        ) : null}
        {note ? <span className="text-io-ink-2 text-[12px]">{note}</span> : null}
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          className="self-start"
          onClick={() => {
            const f = document.querySelector<HTMLInputElement>(
              '[data-part="no-source"] input[name="reason"]'
            )
            go(f?.value.trim() || 'no source available')
          }}
        >
          {choice === 'widen' || choice === 'research' ? 'Open supplier research' : 'Go ahead'}
        </Button>
      </section>
    </div>
  )
}
