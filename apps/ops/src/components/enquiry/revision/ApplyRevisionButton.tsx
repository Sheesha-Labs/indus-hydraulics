'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { applyRevisionAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/revision'

/** Board 24 · the one primary: Apply revision (once; the page then shows it applied). */
export default function ApplyRevisionButton({
  enquiryRef,
  label,
  disabled,
}: {
  enquiryRef: string
  label: string
  disabled: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant="primary"
        busy={pending}
        disabled={pending || disabled}
        onClick={() =>
          start(async () => {
            setMessage(null)
            const r = await applyRevisionAction({ enquiryRef, label })
            if (!r.success) return setMessage(r.error)
            router.refresh()
          })
        }
      >
        Apply revision
      </Button>
      {message ? (
        <span role="alert" className="text-io-bad text-[12px]">
          {message}
        </span>
      ) : null}
    </span>
  )
}
