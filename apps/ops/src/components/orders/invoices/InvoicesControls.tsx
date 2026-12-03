'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  discardInvoiceAction,
  draftInvoiceAction,
  sendInvoiceAction,
} from '../../../app/(console)/orders/[ref]/invoices/actions/invoices'

/** Board 46 · the Invoices tab's controls (S26-T03). */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, done: string | null = null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done)
      router.refresh()
    })
  return { pending, message, run }
}
const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null

export function DraftInvoice({
  orderRef,
  shipmentId,
  label,
}: {
  orderRef: string
  shipmentId: string
  label: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => run(() => draftInvoiceAction({ orderRef, shipmentId }), 'Drafted.')}
      >
        Draft for {label.toLowerCase()}
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function DiscardDraft({ orderRef, invoiceId }: { orderRef: string; invoiceId: string }) {
  const { pending, run } = useRun()
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => run(() => discardInvoiceAction({ orderRef, invoiceId }))}
    >
      Discard draft
    </Button>
  )
}

export function SendInvoice({
  orderRef,
  invoiceId,
  blocked,
  primary,
}: {
  orderRef: string
  invoiceId: string
  blocked: string | null
  primary: boolean
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2" title={blocked ?? undefined}>
      <Msg m={message} />
      <Button
        variant={primary ? 'primary' : 'secondary'}
        disabled={pending || !!blocked}
        onClick={() => run(() => sendInvoiceAction({ orderRef, invoiceId }))}
      >
        Send invoice
      </Button>
    </span>
  )
}
