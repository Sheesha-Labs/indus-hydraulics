'use client'

import { Button, Select } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { recordAckAction } from '../../../app/(console)/orders/[ref]/suppliers/actions/matching'

/**
 * Board 71 · what the supplier's document says, entered from it: their reference, the price basis, a packing or
 * freight charge, and each line's quantity, unit price, description and ready date (blank = as on our PO).
 */
export default function AckEntryForm({
  orderRef,
  poId,
  lines,
}: {
  orderRef: string
  poId: string
  lines: Array<{ position: number; description: string; qty: string; unitPrice: string }>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [kind, setKind] = useState<'acknowledgement' | 'proforma'>('acknowledgement')
  const [ref, setRef] = useState('')
  const [incoterm, setIncoterm] = useState('')
  const [packing, setPacking] = useState('')
  const [rows, setRows] = useState(
    Object.fromEntries(
      lines.map((l) => [l.position, { qty: '', price: '', description: '', ready: '' }])
    )
  )
  const [message, setMessage] = useState<string | null>(null)
  const field =
    'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 w-full border px-2 text-[12px] tabular-nums'
  const n = (s: string) => (s.trim() ? Number(s) : null)
  return (
    <form
      aria-label="Record the supplier's document"
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          setMessage(null)
          const r = await recordAckAction({
            orderRef,
            poId,
            kind,
            ref,
            date: null,
            incoterm: incoterm.trim() || null,
            charges: packing.trim() ? { packing: Number(packing) } : {},
            lines: lines.map((l) => {
              const v = rows[l.position]!
              return {
                position: l.position,
                description: v.description.trim() || null,
                qty: n(v.qty) ?? Number(l.qty),
                unitPrice: n(v.price) ?? Number(l.unitPrice),
                readyDate: v.ready || null,
              }
            }),
          })
          if (!r.success) return setMessage(r.error)
          router.refresh()
        })
      }}
    >
      <div className="grid grid-cols-[160px_minmax(0,1fr)_minmax(0,1fr)_120px] gap-2">
        <Select
          aria-label="Document"
          size="md"
          value={kind}
          onChange={(e) => setKind(e.currentTarget.value as 'acknowledgement' | 'proforma')}
          options={[
            { value: 'acknowledgement', label: 'Acknowledgement' },
            { value: 'proforma', label: 'Proforma' },
          ]}
        />
        <input
          aria-label="Their reference"
          placeholder="Their reference"
          value={ref}
          onChange={(e) => setRef(e.currentTarget.value)}
          className={field}
        />
        <input
          aria-label="Price basis as they state it"
          placeholder="Price basis (e.g. EXW works)"
          value={incoterm}
          onChange={(e) => setIncoterm(e.currentTarget.value)}
          className={field}
        />
        <input
          aria-label="Packing charge"
          placeholder="Packing"
          inputMode="decimal"
          value={packing}
          onChange={(e) => setPacking(e.currentTarget.value)}
          className={field}
        />
      </div>
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr className="text-io-ink-3 text-left text-[10.5px] tracking-[0.1em] uppercase">
            <th className="py-1.5 font-medium">#</th>
            <th className="py-1.5 font-medium">Their description (if different)</th>
            <th className="py-1.5 font-medium">Qty</th>
            <th className="py-1.5 font-medium">Unit price</th>
            <th className="py-1.5 font-medium">Ready</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => {
            const v = rows[l.position]!
            const set = (k: keyof typeof v, value: string) =>
              setRows({ ...rows, [l.position]: { ...v, [k]: value } })
            return (
              <tr key={l.position}>
                <td className="text-io-ink-3 py-1 pr-2 tabular-nums">{l.position}</td>
                <td className="py-1 pr-2">
                  <input
                    aria-label={`Line ${l.position}, their description`}
                    placeholder={l.description}
                    value={v.description}
                    onChange={(e) => set('description', e.currentTarget.value)}
                    className={field}
                  />
                </td>
                <td className="w-[80px] py-1 pr-2">
                  <input
                    aria-label={`Line ${l.position}, quantity`}
                    placeholder={l.qty}
                    inputMode="decimal"
                    value={v.qty}
                    onChange={(e) => set('qty', e.currentTarget.value)}
                    className={field}
                  />
                </td>
                <td className="w-[110px] py-1 pr-2">
                  <input
                    aria-label={`Line ${l.position}, unit price`}
                    placeholder={l.unitPrice}
                    inputMode="decimal"
                    value={v.price}
                    onChange={(e) => set('price', e.currentTarget.value)}
                    className={field}
                  />
                </td>
                <td className="w-[140px] py-1">
                  <input
                    aria-label={`Line ${l.position}, ready date`}
                    type="date"
                    value={v.ready}
                    onChange={(e) => set('ready', e.currentTarget.value)}
                    className={field}
                  />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="flex items-center justify-end gap-3">
        {message ? (
          <span role="alert" className="text-io-bad text-[12px]">
            {message}
          </span>
        ) : null}
        <Button type="submit" variant="secondary" busy={pending} disabled={pending || !ref.trim()}>
          Record and match
        </Button>
      </div>
    </form>
  )
}
