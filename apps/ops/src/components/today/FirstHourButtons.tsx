'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import {
  archiveWalkthroughAction,
  dismissFirstHourAction,
  startWalkthroughAction,
} from '../../app/(console)/today/actions/first-hour'

/** "Use this one" on a candidate email (the first is the page's primary, the rest secondary). */
export function UseThisOne({ messageId, primary }: { messageId: string; primary: boolean }) {
  const [pending, start] = useTransition()
  const { toast } = useToast()
  const router = useRouter()
  return (
    <Button
      variant={primary ? 'primary' : 'secondary'}
      size="sm"
      busy={pending}
      onClick={() =>
        start(async () => {
          const r = await startWalkthroughAction({ messageId })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else {
            toast({
              kind: 'success',
              title: 'The Assistant is setting it up. Nothing is sent to anyone.',
            })
            router.refresh()
          }
        })
      }
    >
      Use this one
    </Button>
  )
}

/** Close the walk-through or the whole checklist (secondary, link-style). */
export function CloseFirstHour({ what }: { what: 'walkthrough' | 'checklist' }) {
  const [pending, start] = useTransition()
  const router = useRouter()
  return (
    <Button
      variant="link"
      size="xs"
      busy={pending}
      onClick={() =>
        start(async () => {
          await (what === 'walkthrough' ? archiveWalkthroughAction({}) : dismissFirstHourAction({}))
          router.refresh()
        })
      }
    >
      {what === 'walkthrough' ? 'Close the walk-through' : 'Hide the first-day guide'}
    </Button>
  )
}
