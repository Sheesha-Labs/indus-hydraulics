'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  acceptVarianceAction,
  queryInvoiceAction,
  recordInvoiceAction,
  recordPackingListAction,
} from '../../../app/(console)/orders/[ref]/exceptions/actions/supplier-documents'

/** Board 200 · supplier documents: the controls (S28-T06). */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px] tabular-nums'
const num = (v: string) => /^\d+(?:\.\d{1,4})?$/.test(v)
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

export function InvoiceForm({
  orderRef,
  supplierPoId,
  currency,
}: {
  orderRef: string
  supplierPoId: string
  currency: string
}) {
  const { pending, message, run } = useRun()
  const [number, setNumber] = useState('')
  const [ccy, setCcy] = useState(currency)
  const [total, setTotal] = useState('')
  const [label, setLabel] = useState('')
  const [charge, setCharge] = useState('')
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <input
        aria-label="Invoice number"
        placeholder="Invoice no."
        value={number}
        onChange={(e) => setNumber(e.currentTarget.value)}
        className={`${field} w-32`}
      />
      <input
        aria-label="Currency"
        value={ccy}
        maxLength={3}
        onChange={(e) => setCcy(e.currentTarget.value.toUpperCase())}
        className={`${field} w-14`}
      />
      <input
        aria-label="Invoice total"
        placeholder="Total"
        inputMode="decimal"
        value={total}
        onChange={(e) => setTotal(e.currentTarget.value)}
        className={`${field} w-28`}
      />
      <input
        aria-label="Extra charge on the invoice"
        placeholder="Extra charge (label)"
        value={label}
        onChange={(e) => setLabel(e.currentTarget.value)}
        className={`${field} w-40`}
      />
      <input
        aria-label="Extra charge amount"
        placeholder="Amount"
        inputMode="decimal"
        value={charge}
        onChange={(e) => setCharge(e.currentTarget.value)}
        className={`${field} w-24`}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !number.trim() || !num(total)}
        onClick={() =>
          run(
            () =>
              recordInvoiceAction({
                orderRef,
                supplierPoId,
                number,
                currency: ccy,
                total,
                charges: label.trim() && num(charge) ? [{ label, amount: charge }] : [],
              }),
            'Invoice recorded and matched.'
          )
        }
      >
        Record invoice
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function PackingListForm({
  orderRef,
  supplierPoId,
}: {
  orderRef: string
  supplierPoId: string
}) {
  const { pending, message, run } = useRun()
  const [number, setNumber] = useState('')
  const [cases, setCases] = useState('')
  const [gross, setGross] = useState('')
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <input
        aria-label="Packing list number"
        placeholder="Packing list no."
        value={number}
        onChange={(e) => setNumber(e.currentTarget.value)}
        className={`${field} w-32`}
      />
      <input
        aria-label="Cases"
        placeholder="Cases"
        inputMode="numeric"
        value={cases}
        onChange={(e) => setCases(e.currentTarget.value)}
        className={`${field} w-16`}
      />
      <input
        aria-label="Gross weight, kg"
        placeholder="Gross kg"
        inputMode="decimal"
        value={gross}
        onChange={(e) => setGross(e.currentTarget.value)}
        className={`${field} w-24`}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !num(gross)}
        onClick={() =>
          run(
            () =>
              recordPackingListAction({
                orderRef,
                supplierPoId,
                number,
                cases: /^\d+$/.test(cases) ? Number(cases) : null,
                grossKg: gross,
              }),
            'Packing list recorded.'
          )
        }
      >
        Record packing list
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function MismatchOptions({
  orderRef,
  exceptionId,
  supplierShort,
  isOwner,
  acceptSub,
}: {
  orderRef: string
  exceptionId: string
  supplierShort: string
  isOwner: boolean
  acceptSub: string
}) {
  const { pending, message, run } = useRun()
  return (
    <div className="grid grid-cols-2 gap-3">
      <section className="border-io-line rounded-io-card flex flex-col gap-2 border px-4 py-3">
        <h3 className="m-0 text-[13.5px] font-medium">Query with {supplierShort}</h3>
        <p className="text-io-ink-3 m-0 text-[12.5px]">Draft in the thread; payment held</p>
        <span>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              run(() => queryInvoiceAction({ orderRef, exceptionId }), 'Drafted in Review.')
            }
          >
            Draft the query
          </Button>
        </span>
      </section>
      <section className="border-io-line rounded-io-card flex flex-col gap-2 border px-4 py-3">
        <h3 className="m-0 text-[13.5px] font-medium">Accept surcharge</h3>
        <p className="text-io-ink-3 m-0 text-[12.5px]">{acceptSub}</p>
        <span>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending || !isOwner}
            onClick={() =>
              run(
                () => acceptVarianceAction({ orderRef, exceptionId }),
                'Accepted · payment released.'
              )
            }
          >
            {isOwner ? 'Accept' : 'The Owner accepts'}
          </Button>
        </span>
      </section>
      <Msg m={message} />
    </div>
  )
}
