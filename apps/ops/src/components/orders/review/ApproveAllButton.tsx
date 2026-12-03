'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { approveBundleAction } from '../../../app/(console)/orders/[ref]/review/actions/bundle'

/** Board 194 · "Approve all n remaining": every card but the supplier POs (those are approved one by one). */
export default function ApproveAllButton({
  orderRef,
  orderId,
  remaining,
}: {
  orderRef: string
  orderId: string
  remaining: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant="secondary"
        busy={pending}
        disabled={pending || remaining === 0}
        onClick={() =>
          start(async () => {
            setMessage(null)
            const r = await approveBundleAction({ orderRef, orderId })
            if (!r.success) return setMessage(r.error)
            setMessage(
              `${r.data.approved} approved${r.data.skipped ? `; ${r.data.skipped} supplier PO${r.data.skipped === 1 ? '' : 's'} wait for you one by one` : ''}${r.data.errors.length ? `; ${r.data.errors[0]}` : ''}.`
            )
            router.refresh()
          })
        }
      >
        Approve all {remaining} remaining
      </Button>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </span>
  )
}
