'use client'

import { useEffect, useState, useTransition } from 'react'
import { Check } from '@indus/ops-ui/status'
import { saveHistoryChoiceAction } from '../../actions/setup'
import { estimateImportScopeAction } from '../../app/(console)/history-import/actions/setup'

/**
 * Setup 3 · Bring in your history (board 81, S20-T03): 12 months (recommended), 24 months, Start fresh, and Zoho
 * Books, which combines with either range. The hours are the live estimate (C33), never "about 2–4 hours". Choosing
 * saves a draft import only; nothing is read until Start import on board 116.
 */
type Choice = '12' | '24' | 'fresh'

function Option({
  checked,
  onSelect,
  title,
  text,
  tag,
  kind,
}: {
  checked: boolean
  onSelect: () => void
  title: string
  text: string
  tag?: string
  kind: 'radio' | 'checkbox'
}) {
  return (
    <label
      className={`rounded-io-card flex cursor-pointer items-start gap-3 border px-4.5 py-4 ${checked ? 'border-io-accent bg-io-accent-wash' : 'border-io-line bg-io-card'}`}
    >
      <input
        type={kind}
        name={kind === 'radio' ? 'history-range' : undefined}
        checked={checked}
        onChange={onSelect}
        className="io-focus accent-io-accent mt-1 h-4 w-4"
      />
      <span className="flex flex-col gap-1.5">
        <span className="text-io-ink flex items-center gap-2 text-[14px] font-medium">
          {title}
          {tag ? (
            <span className="bg-io-accent-tint text-io-accent rounded-io-tag px-1.5 py-0.5 text-[11.5px] font-normal">
              {tag}
            </span>
          ) : null}
        </span>
        <span className="text-io-ink-2 text-[12.5px] leading-[1.5]">{text}</span>
      </span>
    </label>
  )
}

export default function HistoryChoice({ initial }: { initial: { choice: Choice; zoho: boolean } }) {
  const [choice, setChoice] = useState<Choice>(initial.choice)
  const [zoho, setZoho] = useState(initial.zoho)
  const [hours, setHours] = useState<{ 12: number | null; 24: number | null }>({
    12: null,
    24: null,
  })
  const [, start] = useTransition()

  useEffect(() => {
    for (const m of [12, 24] as const)
      void estimateImportScopeAction({
        sources: ['gmail_sales', 'gmail_purchase'],
        monthsBack: m,
      }).then((r) => {
        if (r.success) setHours((h) => ({ ...h, [m]: r.data.hours }))
      })
  }, [])

  const save = (c: Choice, z: boolean) =>
    start(async () => void (await saveHistoryChoiceAction({ choice: c, zoho: z })))
  const est = (m: 12 | 24) =>
    hours[m] === null
      ? 'working out the time'
      : hours[m] === 0
        ? 'nothing to read yet'
        : `about ${hours[m]} ${hours[m] === 1 ? 'hour' : 'hours'}`

  return (
    <div data-built="setup-history" className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4" role="radiogroup" aria-label="How much history">
        <Option
          kind="radio"
          checked={choice === '12'}
          onSelect={() => (setChoice('12'), save('12', zoho))}
          title="Read the last 12 months"
          tag="Recommended"
          text={`sales@ and purchase@ · ${est(12)} · you can keep working`}
        />
        <Option
          kind="radio"
          checked={choice === '24'}
          onSelect={() => (setChoice('24'), save('24', zoho))}
          title="Read the last 24 months"
          text={`More price history and supplier records · ${est(24)}`}
        />
        <Option
          kind="radio"
          checked={choice === 'fresh'}
          onSelect={() => (setChoice('fresh'), save('fresh', zoho))}
          title="Start fresh"
          text="Only new mail from today. History builds as you work."
        />
        <Option
          kind="checkbox"
          checked={zoho}
          onSelect={() => (setZoho(!zoho), save(choice, !zoho))}
          title="Import from Zoho Books"
          text="Estimates, contacts and invoices. Can be combined with reading mail."
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <section
          aria-label="What will be built"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
        >
          <p className="io-eyebrow m-0">What will be built</p>
          {[
            'Clients and their contacts',
            'Suppliers, with what each quoted',
            'Past enquiries and quotations',
            'A price history per part number',
          ].map((t) => (
            <p key={t} className="text-io-ink m-0 flex items-center gap-2.5 text-[13px]">
              <Check mark="ok" label="Will be built" />
              {t}
            </p>
          ))}
        </section>
        <section
          aria-label="Nothing is created without you"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-2 border px-4.5 py-4"
        >
          <p className="io-eyebrow m-0">Nothing is created without you</p>
          <p className="text-io-ink m-0 text-[13px] leading-[1.6]">
            Nothing is created without you: every client and supplier goes to a review list first.
            The import starts when your mailboxes are connected and you press Start import in
            Settings › Data › History import.
          </p>
        </section>
      </div>
    </div>
  )
}
