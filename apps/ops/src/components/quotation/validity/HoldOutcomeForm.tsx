'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { recordHoldAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/validity'

/** Board 65 · a supplier answered the hold request: the new date (the original is kept), or a refusal. */
export default function HoldOutcomeForm({
  enquiryRef,
  supplierQuoteId,
  supplier,
}: {
  enquiryRef: string
  supplierQuoteId: string
  supplier: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [until, setUntil] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const save = (outcome: 'extended' | 'refused') =>
    start(async () => {
      setMessage(null)
      const r = await recordHoldAction({
        enquiryRef,
        supplierQuoteId,
        outcome,
        until: outcome === 'extended' ? until || null : null,
        maxDays: null,
      })
      if (!r.success) return setMessage(r.error)
      router.refresh()
    })
  return (
    <span className="flex flex-wrap items-center gap-2 text-[12px]">
      <input
        type="date"
        aria-label={`${supplier}: new validity date`}
        value={until}
        onChange={(e) => setUntil(e.currentTarget.value)}
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12px] tabular-nums"
      />
      <Button
        size="sm"
        variant="ghost"
        disabled={pending || !until}
        onClick={() => save('extended')}
      >
        Extended
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => save('refused')}>
        Refused
      </Button>
      {message ? (
        <span role="alert" className="text-io-bad">
          {message}
        </span>
      ) : null}
    </span>
  )
}
