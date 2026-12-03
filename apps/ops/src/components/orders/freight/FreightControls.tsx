'use client'

import { Button, Checkbox, Select } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  bookFreightAction,
  captureFreightAction,
  requestFreightAction,
  selectFreightAction,
} from '../../../app/(console)/orders/[ref]/freight/actions/freight'
import type { ForwarderOption } from '../../../server/directory/forwarders'

/** Board 43 · the Freight tab's controls (S25-T03, T04). The figures are computed on the server. */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]'
const COMPONENTS = [
  ['pickup', 'Pick-up'],
  ['exportClearance', 'Export clearance'],
  ['insurance', 'Insurance'],
  ['uaeCustoms', 'UAE customs'],
  ['delivery', 'Delivery to site'],
] as const

function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, done: (d: unknown) => string | null = () => null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done(r.data))
      router.refresh()
    })
  return { pending, message, run }
}

export function RequestForm({
  orderRef,
  forwarders,
  missing,
}: {
  orderRef: string
  forwarders: ForwarderOption[]
  missing: string[]
}) {
  const { pending, message, run } = useRun()
  const [picked, setPicked] = useState<string[]>(forwarders.slice(0, 3).map((f) => f.id))
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      {forwarders.map((f) => (
        <Checkbox
          key={f.id}
          label={f.name}
          checked={picked.includes(f.id)}
          disabled={!f.contactEmail}
          onChange={(e) => {
            const on = e.currentTarget.checked
            setPicked((p) => (on ? [...p, f.id] : p.filter((x) => x !== f.id)))
          }}
        />
      ))}
      {missing.length ? <p className="text-io-warn m-0 text-[12px]">{missing.join('; ')}</p> : null}
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !picked.length}
        onClick={() =>
          run(
            () => requestFreightAction({ orderRef, forwarderIds: picked }),
            (d) => `${(d as { drafted: number }).drafted} requests drafted in Review.`
          )
        }
      >
        Request quotes from {picked.length} forwarder{picked.length === 1 ? '' : 's'}
      </Button>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}

export function SelectButton({ orderRef, quoteId }: { orderRef: string; quoteId: string }) {
  const { pending, run } = useRun()
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => run(() => selectFreightAction({ orderRef, quoteId }))}
    >
      Choose
    </Button>
  )
}

export function BookButton({
  orderRef,
  quoteId,
  label,
  needsReason,
  blocked,
}: {
  orderRef: string
  quoteId: string
  label: string
  needsReason: boolean
  blocked: string | null
}) {
  const { pending, message, run } = useRun()
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      {needsReason && !blocked ? (
        <label className="flex flex-col gap-1">
          Why book below the floor
          <input
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            className={field}
          />
        </label>
      ) : null}
      <Button
        variant="primary"
        disabled={pending || !!blocked || (needsReason && reason.trim().length < 3)}
        onClick={() =>
          run(
            () => bookFreightAction({ orderRef, quoteId, reason: reason.trim() || null }),
            () => 'The booking is drafted in Review.'
          )
        }
      >
        {label}
      </Button>
      {blocked ? <p className="text-io-ink-3 m-0 text-[12px]">{blocked}</p> : null}
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}

export function CaptureForm({
  orderRef,
  forwarders,
  today,
}: {
  orderRef: string
  forwarders: ForwarderOption[]
  today: string
}) {
  const { pending, message, run } = useRun()
  const [forwarderId, setForwarderId] = useState(forwarders[0]?.id ?? '')
  const [mode, setMode] = useState<
    'sea_lcl' | 'sea_fcl' | 'air_consolidation' | 'air_express' | 'road' | 'courier'
  >('sea_lcl')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [transit, setTransit] = useState('')
  const [valid, setValid] = useState('')
  const [quoteDate, setQuoteDate] = useState(today)
  const [ref, setRef] = useState('')
  const [route, setRoute] = useState('')
  const [inc, setInc] = useState<Record<string, boolean>>({
    pickup: true,
    exportClearance: true,
    insurance: false,
    uaeCustoms: false,
    delivery: false,
  })
  if (!forwarders.length)
    return <p className="text-io-ink-2 m-0 text-[12.5px]">No forwarders in the directory yet.</p>
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <div className="flex flex-wrap gap-2">
        <Select
          inlineLabel="Forwarder"
          value={forwarderId}
          onChange={(e) => setForwarderId(e.currentTarget.value)}
          options={forwarders.map((f) => ({ value: f.id, label: f.name }))}
        />
        <Select
          inlineLabel="Mode"
          value={mode}
          onChange={(e) => setMode(e.currentTarget.value as typeof mode)}
          options={[
            { value: 'sea_lcl', label: 'Sea LCL' },
            { value: 'sea_fcl', label: 'Sea FCL' },
            { value: 'air_consolidation', label: 'Air consol' },
            { value: 'air_express', label: 'Air express' },
            { value: 'road', label: 'Road' },
            { value: 'courier', label: 'Courier' },
          ]}
        />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1">
          Amount
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.currentTarget.value.replace(/[^\d.]/g, ''))}
            className={`${field} tabular-nums`}
          />
        </label>
        <label className="flex flex-col gap-1">
          Currency
          <input
            value={currency}
            maxLength={3}
            onChange={(e) => setCurrency(e.currentTarget.value.toUpperCase())}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          Transit days
          <input
            inputMode="numeric"
            value={transit}
            onChange={(e) => setTransit(e.currentTarget.value.replace(/\D/g, ''))}
            className={`${field} tabular-nums`}
          />
        </label>
        <label className="flex flex-col gap-1">
          Quote date
          <input
            type="date"
            value={quoteDate}
            onChange={(e) => setQuoteDate(e.currentTarget.value)}
            className={`${field} tabular-nums`}
          />
        </label>
        <label className="flex flex-col gap-1">
          Valid until
          <input
            type="date"
            value={valid}
            onChange={(e) => setValid(e.currentTarget.value)}
            className={`${field} tabular-nums`}
          />
        </label>
        <label className="flex flex-col gap-1">
          Their reference
          <input value={ref} onChange={(e) => setRef(e.currentTarget.value)} className={field} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        Route
        <input
          value={route}
          onChange={(e) => setRoute(e.currentTarget.value)}
          placeholder="e.g. Genoa → Jebel Ali"
          className={field}
        />
      </label>
      <fieldset className="m-0 flex flex-wrap gap-3 border-0 p-0">
        <legend className="text-io-ink-3 mb-1 text-[11.5px]">Included in the price</legend>
        {COMPONENTS.map(([k, label]) => (
          <Checkbox
            key={k}
            label={label}
            checked={!!inc[k]}
            onChange={(e) => {
              const on = e.currentTarget.checked
              setInc((p) => ({ ...p, [k]: on }))
            }}
          />
        ))}
      </fieldset>
      <Button
        size="sm"
        variant="secondary"
        disabled={
          pending || !forwarderId || !/^\d+(?:\.\d{1,4})?$/.test(amount) || currency.length !== 3
        }
        onClick={() =>
          run(
            () =>
              captureFreightAction({
                orderRef,
                forwarderId,
                forwarderRef: ref.trim() || null,
                mode,
                route: route.trim() || null,
                transitDays: transit ? Number(transit) : null,
                etaDate: null,
                amount,
                currency,
                includes: {
                  pickup: !!inc.pickup,
                  exportClearance: !!inc.exportClearance,
                  insurance: !!inc.insurance,
                  uaeCustoms: !!inc.uaeCustoms,
                  delivery: !!inc.delivery,
                },
                validUntil: valid || null,
                quoteDate,
              }),
            () => 'Quote recorded.'
          )
        }
      >
        Record quote
      </Button>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}
