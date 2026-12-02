'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { KeyValue } from '@indus/ops-ui/card'
import { Button, ButtonLink, Checkbox, RadioGroup, Select, Toggle } from '@indus/ops-ui/controls'
import {
  fillPriceScheduleAction,
  overrideTermAction,
  setLineNotQuotedAction,
  setLineVatAction,
  setQuotationVatAction,
  setTermsPresetAction,
  setVatNoteLineAction,
  updateQuotationHeaderAction,
} from '../../app/(console)/enquiries/[ref]/quotation/actions/quotation'
import type { QuotationTabView } from '../../data/quotation-tab'

/**
 * Board 156's side column: VAT per quotation (radio cards, the optional VAT line), the header (number or "next
 * free", validity, the client's reference, currency and Incoterm), the lines without a price (a reason editor for
 * Not quoted), terms (preset, this quotation's own wording, the client RFQ difference) and the deviations, with
 * "Preview PDF". Owner only; each change saves and the A4 redraws.
 */
type Side = NonNullable<QuotationTabView['side']>
type Run = (p: Promise<{ success: boolean; error?: string }>) => void

const card = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-5 py-4'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={card} aria-label={title}>
      <h2 className="io-eyebrow m-0">{title}</h2>
      {children}
    </section>
  )
}

const VAT_OPTIONS = [
  {
    value: 'export_zero_rated' as const,
    label: 'Export: zero-rated',
    sub: 'Prints “Zero-rated export” in the totals',
  },
  {
    value: 'local_standard' as const,
    label: 'Local: 5%',
    sub: 'Shows AED VAT when the quotation is not in AED',
  },
  { value: 'mixed' as const, label: 'Mixed', sub: 'Goods 0%, local services 5%' },
]

export default function QuotationSide({
  v,
  side,
}: {
  v: Pick<QuotationTabView, 'enquiryRef' | 'quotationId' | 'version'>
  side: Side
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const run: Run = (p) =>
    start(async () => {
      const r = await p
      setError(r.success ? null : (r.error ?? 'It did not work.'))
      router.refresh()
    })
  const base = { enquiryRef: v.enquiryRef, quotationId: v.quotationId, version: v.version }

  return (
    <div className="flex flex-col gap-3.5" aria-busy={pending}>
      {error ? (
        <p role="alert" className="text-io-bad text-[12.5px]">
          {error}
        </p>
      ) : null}
      <Section title="VAT · per quotation">
        <RadioGroup
          name="vat"
          legend="VAT treatment"
          hideLegend
          value={side.vat}
          options={VAT_OPTIONS}
          onValueChange={(t) =>
            run(
              setQuotationVatAction({ enquiryRef: v.enquiryRef, version: v.version, treatment: t })
            )
          }
        />
        {side.vat === 'mixed' ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-io-ink-3 text-[12px]">Lines taxed at 5% (local services):</p>
            {side.mixedLines.map((l) => (
              <Checkbox
                key={l.enquiryLineId}
                checked={l.local}
                label={`Line ${l.no} · ${l.description}`}
                onChange={(e) =>
                  run(
                    setLineVatAction({
                      enquiryRef: v.enquiryRef,
                      version: v.version,
                      enquiryLineId: l.enquiryLineId,
                      vat: e.target.checked ? 'local_standard' : 'export_zero_rated',
                    })
                  )
                }
              />
            ))}
          </div>
        ) : null}
        <Toggle
          checked={side.vatNoteLine}
          label={`Add “${side.vatWording}”`}
          sub="Krishan’s boilerplate line is optional, never forced."
          onCheckedChange={(on) => run(setVatNoteLineAction({ ...base, on }))}
        />
      </Section>

      <HeaderSection side={side} base={base} run={run} />

      {side.unpriced.length ? (
        <Section title="Lines without a price">
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {side.unpriced.map((l) => (
              <UnpricedLine
                key={l.enquiryLineId}
                l={l}
                enquiryRef={v.enquiryRef}
                version={v.version}
                run={run}
              />
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Terms">
        {side.presets.length ? (
          <Select
            aria-label="Terms preset"
            inlineLabel="Preset"
            value={side.presetId ?? ''}
            options={[
              ...(side.presetId ? [] : [{ value: '', label: 'Choose a preset', disabled: true }]),
              ...side.presets,
            ]}
            onChange={(e) => run(setTermsPresetAction({ ...base, presetId: e.target.value }))}
          />
        ) : (
          <p className="text-io-ink-3 text-[12.5px]">
            No terms preset yet ·{' '}
            <Link className="io-focus text-io-accent" href={'/settings/terms' as Route}>
              Settings › Offer terms
            </Link>
          </p>
        )}
        {side.differs.map((d) => (
          <p key={d} className="bg-io-note-warn rounded-io-ctl text-io-ink px-3 py-2 text-[12.5px]">
            {d}
          </p>
        ))}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {side.terms.map((t) => (
            <TermRow key={t.code} t={t} base={base} run={run} />
          ))}
        </ul>
      </Section>

      {side.priceSchedule ? (
        <Section title="Client's own price schedule">
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            RFQ requires “{side.priceSchedule.fileName}” filled.
            {side.priceSchedule.filledName
              ? ` Filled as “${side.priceSchedule.filledName}”, attached beside the PDF.`
              : ''}
          </p>
          {side.priceSchedule.skipped.length ? (
            <p className="text-io-warn m-0 text-[12px]">
              Left untouched: {side.priceSchedule.skipped.join(', ')}
            </p>
          ) : null}
          <div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                run(
                  fillPriceScheduleAction({ enquiryRef: v.enquiryRef, quotationId: v.quotationId })
                )
              }
            >
              {side.priceSchedule.filledName
                ? 'Fill it again from these prices'
                : `Fill client’s form · ${side.priceSchedule.sheet} · ${side.priceSchedule.rows} rows mapped`}
            </Button>
          </div>
        </Section>
      ) : null}

      <Section title="Deviations">
        <p className="text-io-ink-2 text-[12.5px]">
          {side.deviations
            ? `${side.deviations} accepted deviation${side.deviations === 1 ? '' : 's'} print under Notes.`
            : 'No accepted deviation.'}{' '}
          <Link
            className="io-focus text-io-accent"
            href={`/enquiries/${v.enquiryRef}/deviations` as Route}
          >
            Deviations tab
          </Link>
        </p>
      </Section>

      <ButtonLink
        variant="secondary"
        href={`/api/quotations/${v.quotationId}/preview`}
        target="_blank"
      >
        Preview PDF ↗
      </ButtonLink>
    </div>
  )
}

function HeaderSection({
  side,
  base,
  run,
}: {
  side: Side
  base: { enquiryRef: string; quotationId: string; version: number }
  run: Run
}) {
  const [editing, setEditing] = useState(false)
  if (!editing)
    return (
      <Section title="Header">
        <KeyValue
          pairs={[
            { label: 'Number', value: side.number },
            { label: 'Validity', value: `Prices valid ${side.validityDays} days` },
            { label: 'Your reference', value: side.clientRef || '—' },
            {
              label: 'Currency · Incoterm',
              value: [side.currency, [side.incoterm, side.incotermPlace].filter(Boolean).join(' ')]
                .filter(Boolean)
                .join(' · '),
            },
          ]}
        />
        <div>
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Edit header
          </Button>
        </div>
      </Section>
    )
  return (
    <Section title="Header">
      <form
        className="grid grid-cols-2 gap-2.5"
        action={(fd) => {
          run(
            updateQuotationHeaderAction({
              ...base,
              validityDays: Number(fd.get('validityDays')),
              clientRef: String(fd.get('clientRef') ?? ''),
              incoterm: String(fd.get('incoterm') ?? ''),
              incotermPlace: String(fd.get('incotermPlace') ?? ''),
            })
          )
          setEditing(false)
        }}
      >
        <Field
          label="Validity (days)"
          name="validityDays"
          defaultValue={String(side.validityDays)}
        />
        <Field label="Your reference" name="clientRef" defaultValue={side.clientRef} />
        <Field label="Incoterm" name="incoterm" defaultValue={side.incoterm} />
        <Field label="Place" name="incotermPlace" defaultValue={side.incotermPlace} />
        <div className="col-span-2 flex gap-2">
          <Button size="sm" variant="secondary" type="submit">
            Save header
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Section>
  )
}

function Field({
  label,
  name,
  defaultValue,
}: {
  label: string
  name: string
  defaultValue: string
}) {
  return (
    <label className="text-io-ink-3 flex flex-col gap-1 text-[11.5px]">
      {label}
      <input
        name={name}
        defaultValue={defaultValue}
        className="io-focus-field border-io-stroke rounded-io-ctl bg-io-card text-io-ink h-9 border px-2.5 text-[13px]"
      />
    </label>
  )
}

function UnpricedLine({
  l,
  enquiryRef,
  version,
  run,
}: {
  l: Side['unpriced'][number]
  enquiryRef: string
  version: number
  run: Run
}) {
  const [reason, setReason] = useState(l.reason ?? '')
  const [open, setOpen] = useState(false)
  return (
    <li className="border-io-line-2 flex flex-col gap-1.5 border-t pt-2.5 first:border-t-0 first:pt-0">
      <p className="text-io-ink text-[13px]">
        Line {l.no} · {l.text}
      </p>
      {l.status === 'not_quoted' ? (
        <p className="text-io-ink-3 text-[12px]">Reason: {l.reason ?? 'no source available'}</p>
      ) : null}
      {open ? (
        <div className="flex items-center gap-2">
          <input
            aria-label={`Reason line ${l.no} is not quoted`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="io-focus-field border-io-stroke rounded-io-ctl bg-io-card text-io-ink h-8 flex-1 border px-2 text-[12.5px]"
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              run(
                setLineNotQuotedAction({
                  enquiryRef,
                  version,
                  enquiryLineId: l.enquiryLineId,
                  reason,
                })
              )
              setOpen(false)
            }}
          >
            Save reason
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
            {l.status === 'not_quoted' ? 'Change reason' : 'Mark not quoted'}
          </Button>
          {l.status === 'not_quoted' ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                run(
                  setLineNotQuotedAction({
                    enquiryRef,
                    version,
                    enquiryLineId: l.enquiryLineId,
                    reason: null,
                  })
                )
              }
            >
              Quote it again
            </Button>
          ) : null}
        </div>
      )}
    </li>
  )
}

function TermRow({
  t,
  base,
  run,
}: {
  t: Side['terms'][number]
  base: { enquiryRef: string; quotationId: string; version: number }
  run: Run
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(t.text)
  return (
    <li className="flex flex-col gap-1">
      <p className="text-io-ink-3 text-[11.5px] tracking-[0.06em] uppercase">
        {t.label}
        {t.overridden ? ' · this quotation’s wording' : ''}
      </p>
      {open ? (
        <>
          <textarea
            aria-label={`${t.label} wording`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            className="io-focus-field border-io-stroke rounded-io-ctl bg-io-card text-io-ink border px-2.5 py-1.5 text-[12.5px]"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                run(overrideTermAction({ ...base, code: t.code, text }))
                setOpen(false)
              }}
            >
              Save wording
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <p className="text-io-ink-2 text-[12.5px]">
          {t.text}{' '}
          {t.locked ? null : (
            <button type="button" className="io-focus text-io-accent" onClick={() => setOpen(true)}>
              Change
            </button>
          )}
          {t.overridden ? (
            <>
              {' · '}
              <button
                type="button"
                className="io-focus text-io-accent"
                onClick={() => run(overrideTermAction({ ...base, code: t.code, text: null }))}
              >
                Use the preset’s
              </button>
            </>
          ) : null}
        </p>
      )}
    </li>
  )
}
