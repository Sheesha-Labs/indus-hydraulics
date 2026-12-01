'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { acceptPickAction } from '../../app/(console)/enquiries/[ref]/compare/actions/picks'

/** "Accept" on a line (S16-T02): the Assistant's suggested source becomes the person's pick. */
export default function AcceptPick({
  enquiryRef,
  lineId,
  quoteLineId,
  lineNo,
}: {
  enquiryRef: string
  lineId: string
  quoteLineId: string
  lineNo: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size="xs"
        variant="secondary"
        disabled={pending}
        aria-label={`Accept the Assistant's pick for line ${lineNo}`}
        onClick={() =>
          start(async () => {
            const r = await acceptPickAction({
              enquiryRef,
              enquiryLineId: lineId,
              supplierQuoteLineId: quoteLineId,
            })
            if (r.success) router.refresh()
            else setError(r.error)
          })
        }
      >
        Accept
      </Button>
      {error ? <span className="text-io-bad text-[11.5px]">{error}</span> : null}
    </span>
  )
}
