'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { createTenderCallTaskAction } from '../../app/(console)/enquiries/[ref]/tender/actions/tender'

/**
 * Board 172's primary when suppliers are past reply-by: one call task for the person who clicks, with each
 * late supplier contact's name and phone. Nothing dials.
 */
export default function CallSuppliersButton({
  enquiryRef,
  label,
}: {
  enquiryRef: string
  label: string
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="primary"
      size="sm"
      aria-busy={pending || undefined}
      onClick={() =>
        start(async () => {
          const r = await createTenderCallTaskAction({ enquiryRef })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else {
            toast({ kind: 'success', title: 'Call task added to Tasks' })
            router.refresh()
          }
        })
      }
    >
      {label}
    </Button>
  )
}
