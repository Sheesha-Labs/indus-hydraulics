'use client'

import { Button, Select } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  bookCostAction,
  closeOrderAction,
} from '../../../app/(console)/orders/[ref]/profit/actions/profit'

/** Board 73 · the Profit tab's controls (S26-T04). */
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]'
const KINDS = [
  'supplier',
  'freight',
  'duty',
  'inspection',
  'bank_charges',
  'insurance',
  'storage',
  'restocking',
  'other',
] as const

export function BookCost({ orderRef }: { orderRef: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const [kind, setKind] = useState<(typeof KINDS)[number]>('freight')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('AED')
  const [note, setNote] = useState('')
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <Select
        inlineLabel="Cost"
        value={kind}
        onChange={(e) => setKind(e.currentTarget.value as typeof kind)}
        options={KINDS.map((k) => ({ value: k, label: k.replace('_', ' ') }))}
      />
      <div className="flex gap-2">
        <input
          aria-label="Amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.currentTarget.value.replace(/[^\d.]/g, ''))}
          className={`${field} tabular-nums`}
        />
        <input
          aria-label="Currency"
          maxLength={3}
          value={currency}
          onChange={(e) => setCurrency(e.currentTarget.value.toUpperCase())}
          className={`${field} w-16`}
        />
      </div>
      <input
        aria-label="Reason or document"
        placeholder="Reason or document"
        value={note}
        onChange={(e) => setNote(e.currentTarget.value)}
        className={field}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !/^\d+(?:\.\d{1,4})?$/.test(amount) || note.trim().length < 3}
        onClick={() =>
          start(async () => {
            const r = await bookCostAction({ orderRef, kind, amount, currency, note })
            setMessage(r.success ? 'Booked.' : r.error)
            if (r.success) router.refresh()
          })
        }
      >
        Book cost
      </Button>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}

export function CloseOrder({ orderRef, blocked }: { orderRef: string; blocked: string | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <span className="flex items-center gap-2" title={blocked ?? undefined}>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
      <Button
        variant="primary"
        disabled={pending || !!blocked}
        onClick={() =>
          start(async () => {
            const r = await closeOrderAction({ orderRef })
            setMessage(r.success ? 'Closed; the margin is final.' : r.error)
            if (r.success) router.refresh()
          })
        }
      >
        Close when paid
      </Button>
    </span>
  )
}
