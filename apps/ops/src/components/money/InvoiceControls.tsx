'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  absorbAction,
  clearHoldAction,
  disputeAction,
  holdWrongEntityAction,
  releaseHoldAction,
  resolveDisputeAction,
} from '../../app/(console)/money/invoices/[no]/actions/invoice'

/** Board 203 · the invoice's controls (S27-T03). */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]'
function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, done: string | null = null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done)
      router.refresh()
    })
  return { pending, message, run }
}
const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null

export function Dispute({ no, invoiceId }: { no: string; invoiceId: string }) {
  const { pending, message, run } = useRun()
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <input
        aria-label="What the client disputes"
        placeholder="What the client disputes"
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
        className={field}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || reason.trim().length < 3}
        onClick={() =>
          run(() => disputeAction({ no, invoiceId, reason }), 'Disputed; reminders frozen.')
        }
      >
        Mark disputed
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function ResolveDispute({ no, invoiceId }: { no: string; invoiceId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(() => resolveDisputeAction({ no, invoiceId }), 'Resolved; reminders re-planned.')
        }
      >
        Dispute resolved
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function Absorb({
  no,
  invoiceId,
  what,
  label,
}: {
  no: string
  invoiceId: string
  what: 'absorb' | 'write_off'
  label: string
}) {
  const { pending, message, run } = useRun()
  const [reason, setReason] = useState('')
  const writeOff = what === 'write_off'
  return (
    <span className="flex flex-col gap-1">
      {writeOff ? (
        <input
          aria-label="Why it is written off"
          placeholder="Why it is written off"
          value={reason}
          onChange={(e) => setReason(e.currentTarget.value)}
          className={field}
        />
      ) : null}
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || (writeOff && reason.trim().length < 3)}
        onClick={() =>
          run(
            () => absorbAction({ no, invoiceId, what, reason: writeOff ? reason : null }),
            'Sent to Zoho; the invoice moves when Zoho confirms.'
          )
        }
      >
        {label}
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function ClearHold({ no, clientId }: { no: string; clientId: string }) {
  const { pending, message, run } = useRun()
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <input
        aria-label="Why the hold is cleared"
        placeholder="Why the hold is cleared"
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
        className={field}
      />
      <Button
        size="sm"
        variant="ghost"
        disabled={pending || reason.trim().length < 3}
        onClick={() => run(() => clearHoldAction({ no, clientId, reason }), 'Hold cleared.')}
      >
        Clear credit hold
      </Button>
      <Msg m={message} />
    </div>
  )
}

/** Board 207 state 2: the bank confirmed the payment is ours after all (the Owner's). */
export function ReleaseHold({ no, paymentId }: { no: string; paymentId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(() => releaseHoldAction({ no, paymentId }), 'Released; it counts again.')
        }
      >
        Confirmed ours · release
      </Button>
      <Msg m={message} />
    </span>
  )
}

/** Board 207 state 2: the remittance names another legal entity; the payment is held and the bank asked. */
export function HoldWrongEntity({
  no,
  paymentId,
  label,
}: {
  no: string
  paymentId: string
  label: string
}) {
  const { pending, message, run } = useRun()
  const [payee, setPayee] = useState('')
  const [open, setOpen] = useState(false)
  if (!open)
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {label}: paid to another entity?
      </Button>
    )
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <input
        aria-label="The entity named on the payment"
        placeholder="The entity named on the payment"
        value={payee}
        onChange={(e) => setPayee(e.currentTarget.value)}
        className={field}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || payee.trim().length < 2}
        onClick={() =>
          run(
            () => holdWrongEntityAction({ no, paymentId, payee }),
            'Held; a task asks you to confirm with the bank.'
          )
        }
      >
        Hold the payment
      </Button>
      <Msg m={message} />
    </div>
  )
}
