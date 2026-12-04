'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { preparePoPaymentsAction } from '../../../app/(console)/orders/[ref]/suppliers/actions/payments'

/** "Prepare payments" on a supplier PO (S27-T04): prepares and checks; approval stays the Owner's on board 204. */
export default function PreparePaymentsButton({
  orderRef,
  poId,
}: {
  orderRef: string
  poId: string
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="secondary"
      size="sm"
      busy={pending}
      onClick={() =>
        start(async () => {
          const r = await preparePoPaymentsAction({ orderRef, poId })
          if (!r.success) {
            toast({ kind: 'error', title: r.error })
            return
          }
          toast(
            !r.data.gateOpen
              ? {
                  kind: 'info',
                  title:
                    'Payments are prepared once the supplier’s acknowledgement or proforma matches the PO',
                }
              : {
                  kind: 'success',
                  title:
                    r.data.prepared > 0
                      ? `${r.data.prepared} payment${r.data.prepared === 1 ? '' : 's'} prepared`
                      : 'Checks re-run',
                }
          )
          router.refresh()
        })
      }
    >
      Prepare payments
    </Button>
  )
}
