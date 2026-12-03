'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { markAllNotificationsRead } from '../../actions/notifications'

export default function MarkAllRead({ disabled }: { disabled: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          const r = await markAllNotificationsRead({})
          if (r.success) router.refresh()
        })
      }
    >
      Mark all read
    </Button>
  )
}
