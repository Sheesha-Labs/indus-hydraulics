'use client'

import { Button } from '@indus/ops-ui/controls'
import { useState, useTransition } from 'react'
import { createOrderFromPoAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/po-check'

/** Board 69 · the one primary: "Create order <ENQ>" (one transaction; opens the order). */
export default function CreateOrderButton({
  enquiryRef,
  poCheckId,
  disabled,
}: {
  enquiryRef: string
  poCheckId: string
  disabled: boolean
}) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant="primary"
        busy={pending}
        disabled={pending || disabled}
        onClick={() =>
          start(async () => {
            setError(null)
            const r = await createOrderFromPoAction({ enquiryRef, poCheckId })
            if (r && !r.success) setError(r.error)
          })
        }
      >
        Create order {enquiryRef}
      </Button>
      {error ? (
        <span role="alert" className="text-io-bad text-[12px]">
          {error}
        </span>
      ) : null}
    </span>
  )
}
