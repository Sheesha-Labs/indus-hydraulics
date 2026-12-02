'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { buildQuotationAction } from '../../app/(console)/enquiries/[ref]/pricing/actions/pricing'

/** "Price these lines": builds the draft quotation from the current picks (#19 then explains it). */
export default function BuildQuotationButton({ enquiryRef }: { enquiryRef: string }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await buildQuotationAction({ enquiryRef })
            setError(r.success ? null : r.error)
            router.refresh()
          })
        }
      >
        Price these lines
      </Button>
      {error ? (
        <p role="alert" className="text-io-bad text-[12px]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
