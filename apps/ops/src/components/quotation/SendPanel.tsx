'use client'

import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button, ButtonLink } from '@indus/ops-ui/controls'
import { requestSendAction } from '../../app/(console)/enquiries/[ref]/quotation/actions/quotation'

/**
 * Board 156's "Send" (S17-T04): asks #20 for the send card of the quotation as it stands, then opens it (board 106).
 * When a card is already open, it links to it; a stale one is prepared again.
 */
export default function SendPanel({
  enquiryRef,
  sendCard,
}: {
  enquiryRef: string
  sendCard: { state: string; stale: boolean } | null
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const href = `/review/quotation/${enquiryRef}` as Route
  if (sendCard && !sendCard.stale)
    return (
      <div className="rounded-io-card border-io-line bg-io-card flex items-center justify-between gap-3 border px-5 py-4">
        <p className="text-io-ink-2 m-0 text-[12.5px]">
          {sendCard.state === 'queued'
            ? 'Sending after the undo window.'
            : 'The send card is waiting for you.'}
        </p>
        <ButtonLink variant="secondary" size="sm" href={href}>
          Open the send card
        </ButtonLink>
      </div>
    )
  return (
    <div className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-io-ink-2 m-0 text-[12.5px]">
          {sendCard?.stale
            ? 'The quotation changed since the send card was made.'
            : 'Ready to send?'}
        </p>
        <Button
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await requestSendAction({ enquiryRef })
              if (!r.success) setError(r.error)
              else router.push(href)
            })
          }
        >
          {sendCard?.stale ? 'Prepare it again' : 'Prepare the send card'}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[12px]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
