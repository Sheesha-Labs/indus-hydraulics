'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { markPlanStepAction } from '../../app/(console)/enquiries/[ref]/tender/actions/tender'

/** Compare and price, Internal review: a person marks them done (the other steps are read from the records). */
export default function PlanStepButton({
  enquiryRef,
  stepKey,
  done,
  label,
}: {
  enquiryRef: string
  stepKey: 'compare_and_price' | 'internal_review'
  done: boolean
  label: string
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="link"
      size="xs"
      aria-busy={pending || undefined}
      aria-label={`${done ? 'Reopen' : 'Mark done'}: ${label}`}
      onClick={() =>
        start(async () => {
          const r = await markPlanStepAction({ enquiryRef, key: stepKey, done: !done })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else router.refresh()
        })
      }
    >
      {done ? 'Reopen' : 'Mark done'}
    </Button>
  )
}
