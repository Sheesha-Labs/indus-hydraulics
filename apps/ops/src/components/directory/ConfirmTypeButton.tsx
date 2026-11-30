'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { confirmTypeAction } from '../../app/(console)/suppliers/[id]/actions/confirm-type'

export default function ConfirmTypeButton({ supplierId }: { supplierId: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await confirmTypeAction({ supplierId })
          if (!r.success) toast({ kind: 'error', title: r.error })
          router.refresh()
        })
      }
    >
      Confirm type
    </Button>
  )
}
