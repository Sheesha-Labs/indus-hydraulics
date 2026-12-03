'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { quotationStateAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/quotation'
import {
  askHoldsAction,
  perLineValidityAction,
} from '../../../app/(console)/enquiries/[ref]/quotation/actions/validity'

/**
 * Board 65 · before sending, one of: ask the suppliers to extend to our date (#23 cards), print validity per line,
 * shorten our validity to the earliest lapse, or send as it is (the Owner's note on the approval). The send stays
 * blocked until one is chosen.
 */
export default function ValidityOptions({
  enquiryRef,
  quotationId,
  version,
  ourUntil,
  earliest,
  isOwner,
  shortCount,
}: {
  enquiryRef: string
  quotationId: string
  version: number
  ourUntil: string
  earliest: string
  isOwner: boolean
  shortCount: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: Promise<{ success: boolean; error?: string }>, done?: string) =>
    start(async () => {
      setMessage(null)
      const r = await p
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      if (done) setMessage(done)
      router.refresh()
    })
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        size="sm"
        busy={pending}
        disabled={pending}
        onClick={() =>
          run(
            askHoldsAction({ enquiryRef, quotationId }),
            `Requests to ${shortCount} supplier${shortCount === 1 ? '' : 's'} are in Review.`
          )
        }
      >
        Ask suppliers to extend to {ourUntil}
      </Button>
      {isOwner ? (
        <>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => run(perLineValidityAction({ enquiryRef, quotationId, version }))}
          >
            Validity per line
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() =>
              run(
                quotationStateAction({
                  kind: 'validity',
                  enquiryRef,
                  quotationId,
                  version,
                  shortenTo: earliest,
                })
              )
            }
          >
            Shorten the quotation to {earliest}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() =>
              run(quotationStateAction({ kind: 'risk_noted', enquiryRef, quotationId, version }))
            }
          >
            Send as it is · risk noted
          </Button>
        </>
      ) : null}
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}
