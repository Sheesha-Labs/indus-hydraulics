'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { notSpamAction } from '../../app/(console)/mail/website/actions/website'

/** Board 238: restore one auto-closed submission and process it normally. */
export default function NotSpamButton({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending}
      aria-label={`Not spam: ${name}`}
      onClick={() =>
        start(async () => {
          const r = await notSpamAction({ id })
          if (!r.success) {
            toast({ kind: 'error', title: r.error })
            return
          }
          toast({
            kind: 'success',
            title: r.data.enquiryRef ? `Restored · ${r.data.enquiryRef}` : 'Restored',
          })
          router.refresh()
        })
      }
    >
      Not spam
    </Button>
  )
}
