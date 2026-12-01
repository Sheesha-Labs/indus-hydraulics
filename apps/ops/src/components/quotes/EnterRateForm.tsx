'use client'

import { Button } from '@indus/ops-ui/controls'
import { Field } from '@indus/ops-ui/form'
import { Banner } from '@indus/ops-ui/status'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'
import { enterFxRateAction } from '../../actions/fx/enter-rate'

/**
 * Enter a Central Bank rate by hand (S15-T02, Owner): for a day the fetch did not store (a failed page, a row with
 * no unit). The rate is typed as printed with its unit; code divides. Never replaces a stored rate.
 */
export default function EnterRateForm({
  enquiryRef,
  today,
}: {
  enquiryRef: string
  today: string
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [pending, start] = useTransition()
  const err = (k: string): { error: string } | Record<string, never> => {
    const e = fields[k]
    return e ? { error: e } : {}
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const f = new FormData(event.currentTarget)
    const text = (k: string) => String(f.get(k) ?? '').trim()
    start(async () => {
      const unit = Number(text('quoteUnit') || '1')
      const r = await enterFxRateAction({
        currency: text('currency').toUpperCase(),
        rateDate: text('rateDate'),
        printedRate: text('printedRate'),
        quoteUnit: (unit === 100 ? 100 : unit === 1000 ? 1000 : 1) as 1 | 100 | 1000,
        note: text('note'),
        sourceUrl: text('sourceUrl') || null,
        enquiryRef,
      })
      if (r.success) {
        setError(null)
        setFields({})
        setDone(`Stored · ${r.data.aedPerUnit} AED per unit`)
        router.refresh()
      } else {
        setFields(r.fieldErrors ?? {})
        setError(r.fieldErrors ? null : r.error)
      }
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-busy={pending || undefined}>
      <div className="grid grid-cols-[90px_minmax(0,1fr)_70px] gap-2.5">
        <Field
          type="text"
          label="Currency"
          name="currency"
          required
          placeholder="EUR"
          {...err('currency')}
        />
        <Field
          type="text"
          label="Rate as printed"
          name="printedRate"
          required
          placeholder="3.9810"
          {...err('printedRate')}
        />
        <Field
          type="select"
          label="Per"
          name="quoteUnit"
          defaultValue="1"
          options={[
            { value: '1', label: '1' },
            { value: '100', label: '100' },
            { value: '1000', label: '1000' },
          ]}
          {...err('quoteUnit')}
        />
      </div>
      <Field
        type="date"
        label="Rate date"
        name="rateDate"
        required
        defaultValue={today}
        {...err('rateDate')}
      />
      <Field
        type="text"
        label="Where it came from"
        name="note"
        required
        placeholder="CBUAE page, read by hand"
        {...err('note')}
      />
      {error ? (
        <Banner tone="bad" className="px-3 py-2.5 text-[12.5px]">
          {error}
        </Banner>
      ) : null}
      {done ? <p className="text-io-ok m-0 text-[12.5px]">{done}</p> : null}
      <div>
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>
          Enter rate
        </Button>
      </div>
    </form>
  )
}
