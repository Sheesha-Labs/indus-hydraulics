'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Field } from '@indus/ops-ui/form'
import { Banner } from '@indus/ops-ui/status'
import {
  addRateCardAction,
  clearOverrideAction,
  overrideComponentAction,
  setHsCodeAction,
} from '../../app/(console)/enquiries/[ref]/compare/actions/landed'

/**
 * Board 149's writes (S16-T03): Override a component (AED and a reason), Clear an override, Add a rate card where
 * freight is a default, Set HS code where duty is. Each recomputes the landed row; the page refreshes.
 */
type Kind = 'freight' | 'insurance' | 'duty' | 'bank_charges' | 'inspection' | 'packing' | 'other'

function useSubmit() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const run = (
    fn: () => Promise<
      { success: true } | { success: false; error: string; fieldErrors?: Record<string, string> }
    >,
    done?: () => void
  ) =>
    start(async () => {
      const r = await fn()
      if (r.success) {
        setError(null)
        setFields({})
        done?.()
        router.refresh()
      } else {
        setFields(r.fieldErrors ?? {})
        setError(r.fieldErrors ? null : r.error)
      }
    })
  const err = (k: string) => (fields[k] ? { error: fields[k] } : {})
  return { pending, error, run, err }
}

export function ComponentRowActions({
  enquiryRef,
  landedCostId,
  kind,
  label,
  overridden,
}: {
  enquiryRef: string
  landedCostId: string
  kind: Kind
  label: string
  overridden: boolean
}) {
  const [open, setOpen] = useState(false)
  const s = useSubmit()
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    s.run(
      () =>
        overrideComponentAction({
          enquiryRef,
          landedCostId,
          kind,
          amountAed: String(f.get('amountAed') ?? ''),
          reason: String(f.get('reason') ?? ''),
        }),
      () => setOpen(false)
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-expanded={open}
          aria-label={`Override ${label}`}
          onClick={() => setOpen((o) => !o)}
        >
          Override
        </Button>
        {overridden ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={s.pending}
            aria-label={`Clear the ${label} override`}
            onClick={() => s.run(() => clearOverrideAction({ enquiryRef, landedCostId, kind }))}
          >
            Clear override
          </Button>
        ) : null}
      </div>
      {open ? (
        <form
          onSubmit={submit}
          className="grid grid-cols-[110px_minmax(0,1fr)_auto] items-end gap-2"
        >
          <Field
            type="text"
            label="AED per unit"
            name="amountAed"
            required
            {...s.err('amountAed')}
          />
          <Field type="text" label="Why" name="reason" required {...s.err('reason')} />
          <Button type="submit" size="sm" variant="secondary" disabled={s.pending}>
            Save
          </Button>
        </form>
      ) : null}
      {s.error ? (
        <Banner tone="bad" className="px-3 py-2 text-[12px]">
          {s.error}
        </Banner>
      ) : null}
    </div>
  )
}

export function RateCardForm({
  enquiryRef,
  enquiryId,
  destination,
  forwarders,
}: {
  enquiryRef: string
  enquiryId: string
  destination: string
  forwarders: { id: string; name: string }[]
}) {
  const [open, setOpen] = useState(false)
  const s = useSubmit()
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const t = (k: string) => String(f.get(k) ?? '').trim()
    s.run(
      () =>
        addRateCardAction({
          enquiryRef,
          enquiryId,
          forwarderId: t('forwarderId'),
          origin: t('origin'),
          destination: t('destination'),
          mode: t('mode') as 'sea_lcl',
          ratePerKg: t('ratePerKg'),
          ratePerCbm: t('ratePerCbm'),
          minCharge: t('minCharge'),
          currency: t('currency'),
          validFrom: t('validFrom'),
          validTo: t('validTo'),
        }),
      () => setOpen(false)
    )
  }
  if (!open)
    return (
      <Button type="button" size="xs" variant="link" onClick={() => setOpen(true)}>
        Add a rate card
      </Button>
    )
  return (
    <form
      onSubmit={submit}
      className="grid grid-cols-2 gap-2.5"
      aria-label="Add a freight rate card"
    >
      <Field
        type="select"
        label="Forwarder"
        name="forwarderId"
        required
        options={[
          { value: '', label: 'Choose' },
          ...forwarders.map((x) => ({ value: x.id, label: x.name })),
        ]}
        {...s.err('forwarderId')}
      />
      <Field
        type="select"
        label="Mode"
        name="mode"
        defaultValue="sea_lcl"
        options={[
          { value: 'sea_lcl', label: 'Sea LCL' },
          { value: 'sea_fcl', label: 'Sea FCL' },
          { value: 'air_consolidation', label: 'Air' },
          { value: 'air_express', label: 'Air express' },
          { value: 'road', label: 'Road' },
          { value: 'courier', label: 'Courier' },
        ]}
        {...s.err('mode')}
      />
      <Field type="text" label="From" name="origin" required {...s.err('origin')} />
      <Field
        type="text"
        label="To"
        name="destination"
        required
        defaultValue={destination}
        {...s.err('destination')}
      />
      <Field type="text" label="Rate per kg" name="ratePerKg" {...s.err('ratePerKg')} />
      <Field type="text" label="Rate per cbm" name="ratePerCbm" {...s.err('ratePerCbm')} />
      <Field type="text" label="Minimum" name="minCharge" {...s.err('minCharge')} />
      <Field
        type="text"
        label="Currency"
        name="currency"
        required
        defaultValue="AED"
        {...s.err('currency')}
      />
      <Field type="date" label="Valid from" name="validFrom" {...s.err('validFrom')} />
      <Field type="date" label="Valid to" name="validTo" {...s.err('validTo')} />
      {s.error ? (
        <Banner tone="bad" className="col-span-2 px-3 py-2 text-[12px]">
          {s.error}
        </Banner>
      ) : null}
      <div className="col-span-2 flex gap-2">
        <Button type="submit" size="sm" variant="secondary" disabled={s.pending}>
          Save rate card
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export function HsCodeForm({
  enquiryRef,
  enquiryLineId,
}: {
  enquiryRef: string
  enquiryLineId: string
}) {
  const [open, setOpen] = useState(false)
  const s = useSubmit()
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    s.run(
      () =>
        setHsCodeAction({
          enquiryRef,
          enquiryLineId,
          code: String(f.get('code') ?? '').trim(),
          dutyPct: String(f.get('dutyPct') ?? '').trim(),
        }),
      () => setOpen(false)
    )
  }
  if (!open)
    return (
      <Button type="button" size="xs" variant="link" onClick={() => setOpen(true)}>
        Set HS code
      </Button>
    )
  return (
    <form
      onSubmit={submit}
      className="grid grid-cols-[minmax(0,1fr)_90px_auto] items-end gap-2"
      aria-label="Set the HS code"
    >
      <Field
        type="text"
        label="HS code"
        name="code"
        required
        placeholder="8481.80"
        {...s.err('code')}
      />
      <Field
        type="text"
        label="Duty"
        name="dutyPct"
        required
        suffix="%"
        defaultValue="5"
        {...s.err('dutyPct')}
      />
      <Button type="submit" size="sm" variant="secondary" disabled={s.pending}>
        Save
      </Button>
      {s.error ? (
        <Banner tone="bad" className="col-span-3 px-3 py-2 text-[12px]">
          {s.error}
        </Banner>
      ) : null}
    </form>
  )
}
