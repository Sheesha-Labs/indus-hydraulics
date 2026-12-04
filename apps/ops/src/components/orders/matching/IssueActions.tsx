'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { resolveIssueAction } from '../../../app/(console)/orders/[ref]/suppliers/actions/matching'

/** Board 71 · one difference: ask the supplier to correct, ask the client to accept, or (the Owner) accept it. */
export default function IssueActions({
  orderRef,
  issueId,
  isOwner,
}: {
  orderRef: string
  issueId: string
  isOwner: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const go = (option: 'accept' | 'ask_supplier_to_correct' | 'ask_client_to_accept') =>
    start(async () => {
      setMessage(null)
      const r = await resolveIssueAction({
        orderRef,
        issueId,
        option,
        reason: reason.trim() || null,
      })
      if (!r.success) return setMessage(r.error)
      router.refresh()
    })
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => go('ask_supplier_to_correct')}
        >
          Ask the supplier to correct
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => go('ask_client_to_accept')}
        >
          Ask the client to accept
        </Button>
      </div>
      {isOwner ? (
        <div className="flex gap-2">
          <input
            aria-label="Why it is accepted"
            placeholder="Why it is accepted"
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 flex-1 border px-3 text-[12.5px]"
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={pending || !reason.trim()}
            onClick={() => go('accept')}
          >
            Accept
          </Button>
        </div>
      ) : null}
      {message ? (
        <span role="alert" className="text-io-bad text-[12px]">
          {message}
        </span>
      ) : null}
    </div>
  )
}
