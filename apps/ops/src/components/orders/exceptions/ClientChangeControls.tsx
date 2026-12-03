'use client'

import { OptionGroup } from '@indus/ops-ui/assistant'
import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  askSupplierAction,
  chooseChargeAction,
  draftClientChangeAction,
  openClientChangeAction,
  resolveClientChangeAction,
  supplierAnswerAction,
} from '../../../app/(console)/orders/[ref]/exceptions/actions/client-change'

/** Board 198 · client change: the controls (S28-T04). */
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

type Kind = 'date_change' | 'quantity_change' | 'cancellation'

export function OpenChange({
  orderRef,
  kind,
  lines,
}: {
  orderRef: string
  kind: Kind
  lines: Array<{ id: string; lineNo: number; description: string; qty: string }>
}) {
  const { pending, message, run } = useRun()
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [qty, setQty] = useState<Record<string, string>>({})
  const [date, setDate] = useState('')
  const [quote, setQuote] = useState('')
  const ids = lines.filter((l) => picked[l.id]).map((l) => l.id)
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center gap-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!picked[l.id]}
                onChange={(e) => setPicked({ ...picked, [l.id]: e.currentTarget.checked })}
              />
              Line {l.lineNo} · {l.description} · {l.qty}
            </label>
            {kind === 'quantity_change' && picked[l.id] ? (
              <input
                aria-label={`New quantity, line ${l.lineNo}`}
                inputMode="numeric"
                value={qty[l.id] ?? ''}
                onChange={(e) => setQty({ ...qty, [l.id]: e.currentTarget.value })}
                className={`${field} w-20`}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {kind === 'date_change' ? (
        <label className="text-io-ink-3 flex items-center gap-2">
          New date
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.currentTarget.value)}
            className={field}
          />
        </label>
      ) : null}
      <textarea
        aria-label="The client's words"
        placeholder="Paste what the client wrote"
        value={quote}
        onChange={(e) => setQuote(e.currentTarget.value)}
        rows={2}
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-2 py-1.5 text-[12.5px]"
      />
      <span className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || !ids.length}
          onClick={() =>
            run(() =>
              openClientChangeAction({
                orderRef,
                kind,
                orderLineIds: ids,
                quote: quote.trim() || null,
                newDate: date || null,
                newQty: Object.fromEntries(
                  ids.filter((id) => /^\d+$/.test(qty[id] ?? '')).map((id) => [id, Number(qty[id])])
                ),
              })
            )
          }
        >
          Open the change
        </Button>
        <Msg m={message} />
      </span>
    </div>
  )
}

export function SupplierAnswer({
  orderRef,
  exceptionId,
  supplierPoLineId,
  supplierPoId,
  asked,
}: {
  orderRef: string
  exceptionId: string
  supplierPoLineId: string
  supplierPoId: string
  asked: boolean
}) {
  const { pending, message, run } = useRun()
  const [fee, setFee] = useState('')
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {!asked ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            run(
              () => askSupplierAction({ orderRef, exceptionId, supplierPoId }),
              'Drafted in Review.'
            )
          }
        >
          Ask
        </Button>
      ) : null}
      <input
        aria-label="Restocking fee %"
        placeholder="fee %"
        inputMode="decimal"
        value={fee}
        onChange={(e) => setFee(e.currentTarget.value)}
        className={`${field} w-16`}
      />
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(() =>
            supplierAnswerAction({
              orderRef,
              exceptionId,
              supplierPoLineId,
              canCancel: true,
              feePct: /^\d+(?:\.\d+)?$/.test(fee) ? Number(fee) : null,
            })
          )
        }
      >
        Can cancel
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(() =>
            supplierAnswerAction({
              orderRef,
              exceptionId,
              supplierPoLineId,
              canCancel: false,
              feePct: null,
            })
          )
        }
      >
        Cannot
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function ChargeOptions({
  orderRef,
  exceptionId,
  items,
  decided,
  suggested,
}: {
  orderRef: string
  exceptionId: string
  items: Array<{ value: string; title: string; sub?: string }>
  decided: string | null
  suggested: string
}) {
  const { pending, message, run } = useRun()
  const [choice, setChoice] = useState(decided ?? suggested)
  return (
    <div className="flex flex-col gap-3">
      <OptionGroup
        name="client-charge"
        legend="Charge to the client"
        value={choice}
        onValueChange={(v) => (decided ? undefined : setChoice(v))}
        items={items.map((i) => ({ ...i, suggested: i.value === suggested }))}
      />
      {decided ? null : (
        <span className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              run(
                () =>
                  chooseChargeAction({
                    orderRef,
                    exceptionId,
                    policy: choice as 'per_terms' | 'cost_only' | 'waive',
                  }),
                'Decided.'
              )
            }
          >
            Decide
          </Button>
          <Msg m={message} />
        </span>
      )}
    </div>
  )
}

export function DraftChange({
  orderRef,
  exceptionId,
  what,
  primary,
  label,
}: {
  orderRef: string
  exceptionId: string
  what: 'client_reply' | 'po_amendments'
  primary: boolean
  label: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant={primary ? 'primary' : 'secondary'}
        disabled={pending}
        onClick={() =>
          run(() => draftClientChangeAction({ orderRef, exceptionId, what }), 'Drafted in Review.')
        }
      >
        {label}
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function ResolveChange({
  orderRef,
  exceptionId,
}: {
  orderRef: string
  exceptionId: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => run(() => resolveClientChangeAction({ orderRef, exceptionId }), 'Applied.')}
      >
        Mark applied
      </Button>
      <Msg m={message} />
    </span>
  )
}
