'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { changeTermAction } from '../../../app/(console)/orders/[ref]/confirmation/actions/confirmation'

/** Board 38 · "Change" on one term: the text as it should print for this order, and why (the preset is untouched). */
export default function TermChange({
  orderRef,
  orderId,
  category,
  label,
  text,
}: {
  orderRef: string
  orderId: string
  category: string
  label: string
  text: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(text)
  const [reason, setReason] = useState('')
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  if (!open)
    return (
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        aria-label={`Change ${label}`}
      >
        Change
      </Button>
    )
  return (
    <form
      aria-label={`Change ${label}`}
      className="flex w-full flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          setMessage(null)
          const r = await changeTermAction({ orderRef, orderId, category, text: value, reason })
          if (!r.success) return setMessage(r.error)
          setOpen(false)
          router.refresh()
        })
      }}
    >
      <textarea
        aria-label={`${label}, as it should print`}
        rows={3}
        value={value}
        onChange={(e) => setValue(e.currentTarget.value)}
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[12.5px]"
      />
      <input
        aria-label="Why it changes for this order"
        placeholder="Why it changes for this order"
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-3 text-[12.5px]"
      />
      <span className="flex items-center justify-end gap-2">
        {message ? (
          <span role="alert" className="text-io-bad text-[12px]">
            {message}
          </span>
        ) : null}
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="secondary" type="submit" busy={pending} disabled={pending}>
          Save term
        </Button>
      </span>
    </form>
  )
}
