'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import {
  logTqCopiedAction,
  markTqPostedAction,
} from '../../app/(console)/enquiries/[ref]/tender/actions/queries'

/** Board 174's primary "Copy text" (clipboard, then recorded) and "Mark posted" (portal or hand tenders). */
export default function TqActions({
  enquiryRef,
  tqId,
  version,
  text,
  canPost,
}: {
  enquiryRef: string
  tqId: string
  version: number
  text: string
  canPost: boolean
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="primary"
        size="sm"
        onClick={() =>
          start(async () => {
            try {
              await navigator.clipboard.writeText(text)
            } catch {
              toast({
                kind: 'error',
                title: 'The browser did not allow copying; select the text instead.',
              })
              return
            }
            await logTqCopiedAction({ enquiryRef, tqId })
            toast({ kind: 'success', title: 'Copied' })
          })
        }
      >
        Copy text
      </Button>
      {canPost ? (
        <Button
          variant="secondary"
          size="sm"
          aria-busy={pending || undefined}
          onClick={() =>
            start(async () => {
              const r = await markTqPostedAction({ enquiryRef, tqId, version })
              if (!r.success) toast({ kind: 'error', title: r.error })
              else router.refresh()
            })
          }
        >
          Mark posted
        </Button>
      ) : null}
    </div>
  )
}
