'use client'

import { Button, Select } from '@indus/ops-ui/controls'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { recordRevisionAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/revision'

/**
 * Board 24, before the impact: a person records the client's revision against the lines as quoted (S23-T01; mail
 * detection is not built). Each line keeps its quantity unless changed; a line can be removed; new lines need a
 * trade group so the right suppliers are asked. One primary: Show impact.
 */
export interface RevisionFormLine {
  lineId: string
  lineNo: number
  description: string
  clientPartNo: string | null
  qty: number
  uom: string
}

type Added = { key: number; description: string; qty: string; uom: string; tradeGroupId: string }

const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-field w-full border px-3 text-[13px] tabular-nums'

export default function RevisionForm({
  enquiryRef,
  enquiryId,
  quotationNumber,
  lines,
  groups,
}: {
  enquiryRef: string
  enquiryId: string
  quotationNumber: string
  lines: RevisionFormLine[]
  groups: Array<{ id: string; name: string }>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [qty, setQty] = useState<Record<string, string>>(
    Object.fromEntries(lines.map((l) => [l.lineId, String(l.qty)]))
  )
  const [removed, setRemoved] = useState<Record<string, boolean>>({})
  const [added, setAdded] = useState<Added[]>([])
  const [note, setNote] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const changed =
    lines.filter((l) => removed[l.lineId] || Number(qty[l.lineId]) !== l.qty).length +
    added.filter((a) => a.description.trim()).length
  return (
    <form
      aria-label="Record the client's revision"
      className="flex flex-col gap-4"
      onSubmit={(ev) => {
        ev.preventDefault()
        start(async () => {
          setMessage(null)
          const r = await recordRevisionAction({
            enquiryRef,
            enquiryId,
            note: note.trim() || null,
            lines: [
              ...lines
                .filter((l) => !removed[l.lineId])
                .map((l) => ({
                  lineId: l.lineId,
                  description: l.description,
                  clientPartNo: l.clientPartNo,
                  qty: Number(qty[l.lineId]),
                  uom: l.uom,
                  specNotes: null,
                  tradeGroupId: null,
                })),
              ...added
                .filter((a) => a.description.trim())
                .map((a) => ({
                  lineId: null,
                  description: a.description.trim(),
                  clientPartNo: null,
                  qty: Number(a.qty),
                  uom: a.uom.trim() || 'pcs',
                  specNotes: null,
                  tradeGroupId: a.tradeGroupId || null,
                })),
            ],
          })
          if (!r.success) return setMessage(r.error)
          router.push(`/enquiries/${enquiryRef}/quotation?revision=${r.data.label}` as Route)
        })
      }}
    >
      <p className="text-io-ink-2 m-0 text-[13px]">
        The lines as the client now wants them, against {quotationNumber}. Unchanged lines stay as
        they are.
      </p>
      <section
        aria-label="Lines as revised"
        className="bg-io-card border-io-line rounded-io-card overflow-hidden border"
      >
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="text-io-ink-3 border-io-line border-b text-left text-[10.5px] tracking-[0.1em] uppercase">
              <th className="px-4 py-3 font-medium">#</th>
              <th className="px-2 py-3 font-medium">Item</th>
              <th className="px-2 py-3 text-right font-medium">Quoted qty</th>
              <th className="px-2 py-3 font-medium">Revised qty</th>
              <th className="px-4 py-3 font-medium">Remove</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.lineId} className="border-io-line border-b last:border-b-0">
                <td className="text-io-ink-3 px-4 py-2 tabular-nums">{l.lineNo}</td>
                <td className="px-2 py-2">{l.description}</td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {l.qty} {l.uom}
                </td>
                <td className="w-[140px] px-2 py-2">
                  <input
                    aria-label={`Revised quantity, line ${l.lineNo}`}
                    inputMode="decimal"
                    disabled={!!removed[l.lineId]}
                    value={qty[l.lineId] ?? ''}
                    onChange={(e) => setQty({ ...qty, [l.lineId]: e.currentTarget.value })}
                    className={field}
                  />
                </td>
                <td className="px-4 py-2">
                  <input
                    type="checkbox"
                    aria-label={`Remove line ${l.lineNo}`}
                    checked={!!removed[l.lineId]}
                    onChange={(e) =>
                      setRemoved({ ...removed, [l.lineId]: e.currentTarget.checked })
                    }
                    className="io-focus size-4"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section aria-label="Lines the client added" className="flex flex-col gap-2">
        <h2 className="io-eyebrow m-0">Added lines</h2>
        {added.map((a, i) => (
          <div key={a.key} className="grid grid-cols-[minmax(0,1fr)_100px_80px_200px] gap-2">
            <input
              aria-label={`New line ${i + 1}, item`}
              placeholder="Item"
              value={a.description}
              onChange={(e) => {
                const v = e.currentTarget.value
                setAdded(added.map((x) => (x.key === a.key ? { ...x, description: v } : x)))
              }}
              className={field}
            />
            <input
              aria-label={`New line ${i + 1}, quantity`}
              inputMode="decimal"
              placeholder="Qty"
              value={a.qty}
              onChange={(e) => {
                const v = e.currentTarget.value
                setAdded(added.map((x) => (x.key === a.key ? { ...x, qty: v } : x)))
              }}
              className={field}
            />
            <input
              aria-label={`New line ${i + 1}, unit`}
              value={a.uom}
              onChange={(e) => {
                const v = e.currentTarget.value
                setAdded(added.map((x) => (x.key === a.key ? { ...x, uom: v } : x)))
              }}
              className={field}
            />
            <Select
              size="md"
              aria-label={`New line ${i + 1}, trade group`}
              value={a.tradeGroupId}
              onChange={(e) => {
                const v = e.currentTarget.value
                setAdded(added.map((x) => (x.key === a.key ? { ...x, tradeGroupId: v } : x)))
              }}
              options={[
                { value: '', label: 'Trade group…' },
                ...groups.map((g) => ({ value: g.id, label: g.name })),
              ]}
            />
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setAdded([
                ...added,
                {
                  key: Date.now(),
                  description: '',
                  qty: '1',
                  uom: 'pcs',
                  tradeGroupId: groups[0]?.id ?? '',
                },
              ])
            }
          >
            + Add a line
          </Button>
        </div>
      </section>
      <label className="flex flex-col gap-1.5 text-[12.5px]">
        Note (what the client wrote, where)
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[13px]"
        />
      </label>
      <div className="flex items-center justify-end gap-3">
        {message ? (
          <p role="alert" className="text-io-bad m-0 text-[12.5px]">
            {message}
          </p>
        ) : null}
        <Button type="submit" variant="primary" busy={pending} disabled={pending || !changed}>
          Show impact
        </Button>
      </div>
    </form>
  )
}
