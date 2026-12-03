'use client'

import { Button, Toggle } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  holdPosAction,
  markReceivedAction,
  remindNowAction,
} from '../../../app/(console)/orders/[ref]/advance/actions/advance'

/** Board 40 · Send reminder now (primary), Mark received manually (a short form), and the PO hold (Owner). */
export default function AdvanceControls({
  orderRef,
  orderId,
  hold,
  isOwner,
  canRemind,
  currency,
}: {
  orderRef: string
  orderId: string
  hold: boolean
  isOwner: boolean
  canRemind: boolean
  currency: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [on, setOn] = useState('')
  const [reference, setReference] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const field =
    'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 w-full border px-3 text-[12.5px] tabular-nums'
  const run = (p: Promise<{ success: boolean; error?: string }>, done: string) =>
    start(async () => {
      setMessage(null)
      const r = await p
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done)
      router.refresh()
    })
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {canRemind ? (
          <Button
            variant="primary"
            busy={pending}
            disabled={pending}
            onClick={() =>
              run(remindNowAction({ orderRef, orderId }), 'The reminder is drafted in Review.')
            }
          >
            Send reminder now
          </Button>
        ) : null}
        <Button variant="secondary" disabled={pending} onClick={() => setOpen(!open)}>
          Mark received manually
        </Button>
      </div>
      {open ? (
        <form
          aria-label="Mark the advance received"
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            run(
              markReceivedAction({
                orderRef,
                orderId,
                amount: Number(amount),
                receivedOn: on,
                reference,
                reason,
              }),
              'Recorded · not in Zoho yet.'
            )
          }}
        >
          <input
            aria-label={`Amount received (${currency})`}
            placeholder={`Amount (${currency})`}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.currentTarget.value)}
            className={field}
          />
          <input
            aria-label="Received on"
            type="date"
            value={on}
            onChange={(e) => setOn(e.currentTarget.value)}
            className={field}
          />
          <input
            aria-label="Bank reference"
            placeholder="Bank reference"
            value={reference}
            onChange={(e) => setReference(e.currentTarget.value)}
            className={field}
          />
          <input
            aria-label="How you know"
            placeholder="How you know (remittance advice, bank app …)"
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            className={field}
          />
          <div>
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              busy={pending}
              disabled={pending || !amount || !on}
            >
              Record receipt
            </Button>
          </div>
        </form>
      ) : null}
      {isOwner ? (
        <Toggle
          checked={hold}
          disabled={pending}
          onCheckedChange={(v) =>
            run(
              holdPosAction({ orderRef, orderId, hold: v }),
              v ? 'Supplier POs are held.' : 'Supplier POs go when approved.'
            )
          }
          label="Hold supplier POs until the advance is received"
        />
      ) : null}
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}
