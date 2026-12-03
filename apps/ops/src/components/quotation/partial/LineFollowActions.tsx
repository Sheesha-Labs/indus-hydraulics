'use client'

import { Button } from '@indus/ops-ui/controls'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  draftFollowUpAction,
  extendLineAction,
} from '../../../app/(console)/enquiries/[ref]/quotation/actions/partial'

/**
 * Board 170's buttons for a line to follow. With a price in: send it as a supplementary (new number) or a revision
 * (-R<n>), the client's preference first. At the give-up date (Branch B): 5 more working days, or another source;
 * the regret itself is the Assistant's card in Review.
 */
export function SendFollowUpButtons({
  enquiryRef,
  suggested,
}: {
  enquiryRef: string
  suggested: 'supplementary' | 'revision' | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const order: Array<'supplementary' | 'revision'> =
    suggested === 'revision' ? ['revision', 'supplementary'] : ['supplementary', 'revision']
  const go = (as: 'supplementary' | 'revision') =>
    start(async () => {
      setMessage(null)
      const r = await draftFollowUpAction({ enquiryRef, as })
      if (!r.success) return setMessage(r.error)
      router.push(r.data.href as Route)
    })
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap gap-2">
        {order.map((as) => (
          <Button
            key={as}
            size="sm"
            variant="secondary"
            busy={pending}
            disabled={pending}
            onClick={() => go(as)}
          >
            {as === 'supplementary' ? 'Send as supplementary' : 'Send as a revision'}
            {as === suggested ? ' (suggested)' : ''}
          </Button>
        ))}
      </span>
      {message ? (
        <span role="alert" className="text-io-bad text-[12px]">
          {message}
        </span>
      ) : null}
    </span>
  )
}

export function ExtendButton({ enquiryRef, lineId }: { enquiryRef: string; lineId: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <span className="flex flex-col gap-1">
      <Button
        size="sm"
        variant="secondary"
        busy={pending}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMessage(null)
            const r = await extendLineAction({ enquiryRef, lineId })
            if (!r.success) return setMessage(r.error)
            router.refresh()
          })
        }
      >
        5 more working days
      </Button>
      {message ? (
        <span role="alert" className="text-io-bad text-[12px]">
          {message}
        </span>
      ) : null}
    </span>
  )
}
