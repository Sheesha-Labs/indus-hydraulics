'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  carrierBookingAction,
  collectedAction,
  openCollectionAction,
  readyEmailAction,
  receivingCheckAction,
} from '../../../app/(console)/orders/[ref]/exceptions/actions/collection'

/** Board 195 · the collection's controls (S28-T01). */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]'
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

export function OpenCollection({ orderRef }: { orderRef: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => run(() => openCollectionAction({ orderRef }))}
      >
        Open collection
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function ReceivingForm({
  orderRef,
  shipmentId,
  rows,
  disabled,
}: {
  orderRef: string
  shipmentId: string
  rows: Array<{
    orderLineId: string
    lineNo: number
    description: string
    poQty: string
    counted: string | null
  }>
  disabled: boolean
}) {
  const { pending, message, run } = useRun()
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.orderLineId, r.counted ?? r.poQty]))
  )
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <table className="w-full border-separate border-spacing-0">
        <thead>
          <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
            <th className="px-2 py-1 font-medium">#</th>
            <th className="px-2 py-1 font-medium">Line</th>
            <th className="px-2 py-1 font-medium">Ordered</th>
            <th className="px-2 py-1 font-medium">Counted</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.orderLineId}>
              <td className="px-2 py-1 tabular-nums">{r.lineNo}</td>
              <td className="px-2 py-1">{r.description}</td>
              <td className="px-2 py-1 tabular-nums">{r.poQty}</td>
              <td className="px-2 py-1">
                <input
                  aria-label={`Counted on line ${r.lineNo}`}
                  inputMode="numeric"
                  disabled={disabled}
                  value={counts[r.orderLineId] ?? ''}
                  onChange={(e) =>
                    setCounts((c) => ({
                      ...c,
                      [r.orderLineId]: e.currentTarget.value.replace(/[^\d.]/g, ''),
                    }))
                  }
                  className={`${field} w-20 tabular-nums`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!disabled ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            run(
              () =>
                receivingCheckAction({
                  orderRef,
                  shipmentId,
                  rows: rows.map((r) => ({
                    orderLineId: r.orderLineId,
                    countedQty: Number(counts[r.orderLineId] ?? 0),
                  })),
                }),
              'Receiving check recorded.'
            )
          }
        >
          Record receiving check
        </Button>
      ) : null}
      <Msg m={message} />
    </div>
  )
}

export function CarrierForm({ orderRef, shipmentId }: { orderRef: string; shipmentId: string }) {
  const { pending, message, run } = useRun()
  const [f, setF] = useState({
    carrierName: '',
    driverName: '',
    driverPhone: '',
    vehicleNo: '',
    collectionWindow: '',
  })
  const set = (k: keyof typeof f) => (e: { currentTarget: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.currentTarget.value }))
  return (
    <div className="mt-2 grid grid-cols-2 gap-2 text-[12.5px]">
      <input
        aria-label="Carrier"
        placeholder="Carrier"
        value={f.carrierName}
        onChange={set('carrierName')}
        className={field}
      />
      <input
        aria-label="Collection window"
        placeholder="Window, e.g. 10 Dec 09:00–12:00"
        value={f.collectionWindow}
        onChange={set('collectionWindow')}
        className={field}
      />
      <input
        aria-label="Driver"
        placeholder="Driver"
        value={f.driverName}
        onChange={set('driverName')}
        className={field}
      />
      <input
        aria-label="Driver phone"
        placeholder="Driver phone"
        value={f.driverPhone}
        onChange={set('driverPhone')}
        className={field}
      />
      <input
        aria-label="Vehicle number"
        placeholder="Vehicle number"
        value={f.vehicleNo}
        onChange={set('vehicleNo')}
        className={field}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={
          pending || f.carrierName.trim().length < 2 || f.collectionWindow.trim().length < 2
        }
        onClick={() =>
          run(
            () =>
              carrierBookingAction({
                orderRef,
                shipmentId,
                carrierName: f.carrierName,
                driverName: f.driverName || null,
                driverPhone: f.driverPhone || null,
                vehicleNo: f.vehicleNo || null,
                collectionWindow: f.collectionWindow,
              }),
            'Carrier recorded.'
          )
        }
      >
        Record carrier
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function ReadyEmail({ orderRef, exceptionId }: { orderRef: string; exceptionId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        variant="primary"
        disabled={pending}
        onClick={() => run(() => readyEmailAction({ orderRef, exceptionId }), 'Drafted in Review.')}
      >
        Draft the email
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function Collected({ orderRef, shipmentId }: { orderRef: string; shipmentId: string }) {
  const { pending, message, run } = useRun()
  const [at, setAt] = useState(() =>
    new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  )
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
      <input
        type="datetime-local"
        aria-label="Collected at"
        value={at}
        onChange={(e) => setAt(e.currentTarget.value)}
        className={`${field} tabular-nums`}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(
            () => collectedAction({ orderRef, shipmentId, collectedAt: at }),
            'Collection recorded.'
          )
        }
      >
        Record collection
      </Button>
      <Msg m={message} />
    </div>
  )
}
