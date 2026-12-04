'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  discardInvoiceAction,
  draftCreditNoteAction,
  draftInvoiceAction,
  sendInvoiceAction,
} from '../../../app/(console)/orders/[ref]/invoices/actions/invoices'
import { undoOutboundAction } from '../../../actions/outbound'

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
  label = 'Send invoice',
}: {
  orderRef: string
  invoiceId: string
  blocked: string | null
  primary: boolean
  label?: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const [outboundId, setOutboundId] = useState<string | null>(null)
  return (
    <span className="flex items-center gap-2" title={blocked ?? undefined}>
      <Msg m={message} />
      {outboundId ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await undoOutboundAction({ outboundId })
              setMessage(r.success ? 'Undone; the number is given back.' : r.error)
              if (r.success) setOutboundId(null)
              router.refresh()
            })
          }
        >
          Undo
        </Button>
      ) : null}
      <Button
        variant={primary ? 'primary' : 'secondary'}
        disabled={pending || !!blocked || !!outboundId}
        onClick={() =>
          start(async () => {
            setMessage(null)
            const r = await sendInvoiceAction({ orderRef, invoiceId })
            if (!r.success) {
              setMessage(r.error)
              return
            }
            setOutboundId(r.data.outboundId)
            setMessage(`${r.data.number} leaves after the undo window`)
            router.refresh()
          })
        }
      >
        {label}
      </Button>
    </span>
  )
}

const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]'

export function CreditNoteForm({
  orderRef,
  invoices,
}: {
  orderRef: string
  invoices: Array<{ id: string; number: string; subtotal: string }>
}) {
  const { pending, message, run } = useRun()
  const [invoiceId, setInvoiceId] = useState(invoices[0]?.id ?? '')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <select
        aria-label="Invoice to correct"
        value={invoiceId}
        onChange={(e) => setInvoiceId(e.currentTarget.value)}
        className={field}
      >
        {invoices.map((i) => (
          <option key={i.id} value={i.id}>
            {i.number}
          </option>
        ))}
      </select>
      <input
        aria-label="Amount to credit, before VAT"
        placeholder="Amount to credit, before VAT"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.currentTarget.value)}
        className={`${field} tabular-nums`}
      />
      <input
        aria-label="Why"
        placeholder="Why (printed on the credit note)"
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
        className={field}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={
          pending || !invoiceId || !/^\d+(\.\d{1,2})?$/.test(amount) || reason.trim().length < 3
        }
        onClick={() =>
          run(
            () => draftCreditNoteAction({ orderRef, invoiceId, amount, reason }),
            'Credit note drafted.'
          )
        }
      >
        Draft credit note
      </Button>
      <Msg m={message} />
    </div>
  )
}
