'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  approvePaymentAction,
  copyInstructionAction,
  markPaidAction,
  refreshPaymentAction,
} from '../../app/(console)/money/payments/[id]/actions/payment'

/** Board 204 · the payment's controls (S27-T04). Approve and Mark as paid are refused on the server for anyone but the Owner. */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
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
  return { pending, message, run, setMessage, start }
}
const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null

export function RefreshChecks({ paymentId }: { paymentId: string }) {
  const { pending, run } = useRun()
  return (
    <Button
      variant="secondary"
      disabled={pending}
      onClick={() => run(() => refreshPaymentAction({ paymentId }))}
    >
      Check again
    </Button>
  )
}

export function ApprovePayment({ paymentId }: { paymentId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Msg m={message} />
      <Button
        variant="primary"
        disabled={pending}
        onClick={() =>
          run(
            () => approvePaymentAction({ paymentId }),
            'Approved. Pay it from the bank, then mark it paid.'
          )
        }
      >
        Approve payment
      </Button>
    </span>
  )
}

export function CopyInstruction({ paymentId }: { paymentId: string }) {
  const { pending, message, setMessage, start } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await copyInstructionAction({ paymentId })
            if (!r.success) return setMessage(r.error)
            await navigator.clipboard.writeText(r.data.text)
            setMessage('Copied.')
          })
        }
      >
        Copy
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function MarkPaid({ paymentId }: { paymentId: string }) {
  const { pending, message, run } = useRun()
  const [ref, setRef] = useState('')
  const [on, setOn] = useState(() => new Date().toISOString().slice(0, 10))
  const field =
    'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]'
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <input
        aria-label="Bank reference"
        placeholder="Bank reference"
        value={ref}
        onChange={(e) => setRef(e.currentTarget.value)}
        className={field}
      />
      <input
        aria-label="Paid on"
        type="date"
        value={on}
        onChange={(e) => setOn(e.currentTarget.value)}
        className={`${field} tabular-nums`}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || ref.trim().length < 3}
        onClick={() =>
          run(() => markPaidAction({ paymentId, bankReference: ref, paidOn: on }), 'Marked paid.')
        }
      >
        Mark as paid…
      </Button>
      <Msg m={message} />
    </div>
  )
}
