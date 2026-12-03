'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  chooseSupplierIssueAction,
  draftSupplierIssueAction,
  openSupplierIssueAction,
  resolveSupplierIssueAction,
  supplierOfferAction,
} from '../../../app/(console)/orders/[ref]/exceptions/actions/supplier-issue'

/** Board 197 · supplier can't deliver: the controls (S28-T03). */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px] tabular-nums'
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

export function OpenIssue({
  orderRef,
  lines,
}: {
  orderRef: string
  lines: Array<{
    supplierPoId: string
    poNumber: string | null
    supplierName: string
    orderLineId: string
    lineNo: number
    description: string
  }>
}) {
  const { pending, message, run } = useRun()
  const [line, setLine] = useState(lines[0]?.orderLineId ?? '')
  const [trigger, setTrigger] = useState<'cancelled' | 'silent' | 'price_change'>('cancelled')
  const [quote, setQuote] = useState('')
  const pick = lines.find((l) => l.orderLineId === line)
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Line"
          value={line}
          onChange={(e) => setLine(e.currentTarget.value)}
          className={field}
        >
          {lines.map((l) => (
            <option key={`${l.supplierPoId}:${l.orderLineId}`} value={l.orderLineId}>
              Line {l.lineNo} · {l.description} · {l.supplierName}
            </option>
          ))}
        </select>
        <select
          aria-label="What happened"
          value={trigger}
          onChange={(e) => setTrigger(e.currentTarget.value as typeof trigger)}
          className={field}
        >
          <option value="cancelled">Supplier cancels</option>
          <option value="silent">Supplier silent</option>
          <option value="price_change">Price change</option>
        </select>
      </div>
      <textarea
        aria-label="The supplier's words"
        placeholder="Paste what the supplier wrote"
        value={quote}
        onChange={(e) => setQuote(e.currentTarget.value)}
        rows={2}
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-2 py-1.5 text-[12.5px]"
      />
      <span className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || !pick}
          onClick={() =>
            pick &&
            run(() =>
              openSupplierIssueAction({
                orderRef,
                supplierPoId: pick.supplierPoId,
                orderLineIds: [pick.orderLineId],
                trigger,
                quote: quote.trim() || null,
              })
            )
          }
        >
          Open the exception
        </Button>
        <Msg m={message} />
      </span>
    </div>
  )
}

export function OfferForm({
  orderRef,
  exceptionId,
  leadWeeks,
  newUnitPrice,
  priceChange,
}: {
  orderRef: string
  exceptionId: string
  leadWeeks: number | null
  newUnitPrice: string | null
  priceChange: boolean
}) {
  const { pending, message, run } = useRun()
  const [weeks, setWeeks] = useState(leadWeeks != null ? String(leadWeeks) : '')
  const [price, setPrice] = useState(newUnitPrice ?? '')
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <label className="text-io-ink-3 flex items-center gap-2">
        Replacement in
        <input
          inputMode="numeric"
          value={weeks}
          onChange={(e) => setWeeks(e.currentTarget.value)}
          className={`${field} w-14`}
        />
        weeks
      </label>
      {priceChange ? (
        <label className="text-io-ink-3 flex items-center gap-2">
          New unit price
          <input
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.currentTarget.value)}
            className={`${field} w-24`}
          />
        </label>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () =>
              supplierOfferAction({
                orderRef,
                exceptionId,
                replacementLeadWeeks: /^\d+$/.test(weeks) ? Number(weeks) : null,
                newUnitPrice: /^\d+(?:\.\d{1,4})?$/.test(price) ? price : null,
              }),
            'Offer recorded.'
          )
        }
      >
        Record the supplier’s offer
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function ChooseOption({
  orderRef,
  exceptionId,
  optionKey,
  needsReason,
  label,
}: {
  orderRef: string
  exceptionId: string
  optionKey: 'wait' | 'resource' | 'partial' | 'accept_new_price'
  needsReason: boolean
  label: string
}) {
  const { pending, message, run } = useRun()
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-wrap items-center gap-2">
      {needsReason ? (
        <input
          aria-label="Your reason"
          placeholder="Below floor · your reason"
          value={reason}
          onChange={(e) => setReason(e.currentTarget.value)}
          className={`${field} min-w-40 flex-1`}
        />
      ) : null}
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || (needsReason && !reason.trim())}
        onClick={() =>
          run(
            () =>
              chooseSupplierIssueAction({
                orderRef,
                exceptionId,
                optionKey,
                reason: reason.trim() || null,
              }),
            'Decided.'
          )
        }
      >
        {label}
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function DraftIssueEmail({
  orderRef,
  exceptionId,
  purpose,
  primary,
  redraft,
}: {
  orderRef: string
  exceptionId: string
  purpose: 'client_notice' | 'supplier_cancellation' | 'refund_request'
  primary: boolean
  redraft: boolean
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant={primary ? 'primary' : 'secondary'}
        disabled={pending}
        onClick={() =>
          run(
            () => draftSupplierIssueAction({ orderRef, exceptionId, purpose }),
            'Drafted in Review.'
          )
        }
      >
        {redraft ? 'Redraft' : 'Draft for review'}
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function ResolveIssue({ orderRef, exceptionId }: { orderRef: string; exceptionId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(() => resolveSupplierIssueAction({ orderRef, exceptionId }), 'Resolved.')
        }
      >
        Mark resolved
      </Button>
      <Msg m={message} />
    </span>
  )
}
