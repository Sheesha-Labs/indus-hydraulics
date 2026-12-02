'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { recomputeLandedAction } from '../../app/(console)/enquiries/[ref]/compare/actions/picks'

/** Lands the enquiry's confirmed quotes again (S16-T02): a missed landing or new rate cards. */
export default function RecomputeLanded({
  enquiryRef,
  enquiryId,
}: {
  enquiryRef: string
  enquiryId: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      type="button"
      variant="link"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await recomputeLandedAction({ enquiryRef, enquiryId })
          if (r.success) router.refresh()
        })
      }
    >
      Land them now
    </Button>
  )
}
