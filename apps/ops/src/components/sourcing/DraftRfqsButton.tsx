'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { draftRfqsAction } from '../../app/(console)/enquiries/[ref]/suppliers/actions/draft-rfqs'

/**
 * "Draft N RFQs" (board 134 rail footer, S12-T04): drafts one email per supplier for every group that has a ref,
 * lines and a shortlist. The drafts arrive in Review as one Send card per ref. Secondary here: the header's
 * "Draft RFQs" is the view's one primary and points at this button.
 */
export default function DraftRfqsButton({
  enquiryId,
  enquiryRef,
  count,
}: {
  enquiryId: string
  enquiryRef: string
  count: number
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  return (
    <Button
      id="draft-rfqs"
      size="lg"
      className="w-full"
      disabled={pending || count === 0}
      onClick={() =>
        start(async () => {
          const r = await draftRfqsAction({ enquiryId, enquiryRef })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else
            toast({
              kind: 'success',
              title: `${r.data.groups} RFQ group${r.data.groups === 1 ? '' : 's'} drafting · the cards arrive in Review`,
            })
          router.refresh()
        })
      }
    >
      Draft {count} RFQ{count === 1 ? '' : 's'}
    </Button>
  )
}
