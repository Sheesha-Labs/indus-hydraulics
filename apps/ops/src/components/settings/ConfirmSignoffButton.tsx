'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { confirmSignoffAction } from '../../app/(console)/settings/actions/settings'

/** "Confirm" on an awaiting value (Owner): the default stays as it is and stops asking. */
export default function ConfirmSignoffButton({
  sourceTable,
  rowKey,
  label,
}: {
  sourceTable: string
  rowKey: string
  label: string
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="secondary"
      size="sm"
      busy={pending}
      aria-label={`Confirm ${label}`}
      onClick={() =>
        start(async () => {
          const r = await confirmSignoffAction({ sourceTable, rowKey })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else router.refresh()
        })
      }
    >
      Confirm
    </Button>
  )
}
