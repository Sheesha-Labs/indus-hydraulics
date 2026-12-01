'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { acceptMarketLevelAction } from '../../app/(console)/enquiries/[ref]/compare/actions/landed'

/** Board 151 "Accept" (market moved): quote at the new level; S17's price guard will not flag this line again. */
export default function AcceptMarket({
  enquiryRef,
  lineIds,
}: {
  enquiryRef: string
  lineIds: string[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            for (const id of lineIds) {
              const r = await acceptMarketLevelAction({
                enquiryRef,
                enquiryLineId: id,
                reason: 'Market moved: quote at the new level',
              })
              if (!r.success) return setError(r.error)
            }
            router.refresh()
          })
        }
      >
        Accept
      </Button>
      {error ? <span className="text-io-bad text-[11.5px]">{error}</span> : null}
    </span>
  )
}
