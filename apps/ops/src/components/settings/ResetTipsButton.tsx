'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useTransition } from 'react'
import { resetTipsAction } from '../../app/(console)/settings/actions/settings'
import { useRouter } from 'next/navigation'

/** "Show tips again": clears this person's dismissed tips. */
export default function ResetTipsButton() {
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const router = useRouter()
  return (
    <Button
      variant="secondary"
      size="sm"
      busy={pending}
      onClick={() =>
        start(async () => {
          const r = await resetTipsAction({})
          toast(
            r.success
              ? { kind: 'success', title: 'Tips will show again' }
              : { kind: 'error', title: r.error }
          )
          // S35-T03: the shell re-reads which tips were dismissed, so each comes back once.
          if (r.success) router.refresh()
        })
      }
    >
      Show tips again
    </Button>
  )
}
