'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useTransition } from 'react'
import { createOverdueTaskAction } from '../../app/(console)/reports/actions/create-overdue-task'

/** "Create call task" on an overdue invoice or advance row: a call task for the person asking. */
export default function CreateCallTask({
  title,
  enquiryId,
}: {
  title: string
  enquiryId: string | null
}) {
  const { toast } = useToast()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="link"
      size="xs"
      aria-busy={pending || undefined}
      aria-label={`Create call task: ${title}`}
      onClick={() =>
        start(async () => {
          const r = await createOverdueTaskAction({ kind: 'call', title, enquiryId })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else toast({ kind: 'success', title: 'Call task added to your tasks' })
        })
      }
    >
      Create call task
    </Button>
  )
}
