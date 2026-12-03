'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { requestAckAction } from '../../../app/(console)/orders/[ref]/confirmation/actions/confirmation'

/** Board 38 · ask #26 to draft (or redraft) the acknowledgement; the card appears in Review. */
export default function RequestAckButton({
  orderRef,
  orderId,
  label,
}: {
  orderRef: string
  orderId: string
  label: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <span className="flex flex-col items-start gap-1">
      <Button
        variant="secondary"
        size="sm"
        busy={pending}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMessage(null)
            const r = await requestAckAction({ orderRef, orderId })
            if (!r.success) return setMessage(r.error)
            setMessage('Drafting · it will be in Review in a moment.')
            router.refresh()
          })
        }
      >
        {label}
      </Button>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </span>
  )
}
