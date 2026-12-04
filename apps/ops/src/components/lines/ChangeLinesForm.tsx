'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { changeLinesAction } from '../../app/(console)/enquiries/[ref]/lines/actions/lines'
import type { ChangeLinesForm as Form } from '../../data/lines'

/**
 * "Change lines" on the Lines tab (S14-T03, board 139's trigger): a new quantity, a spec note, a dropped line or a
 * line added to a trade group. Saving records each change against the line; the suppliers it affects get an RFQ
 * update card in Review (Draft and ask) and their captured prices on a changed line are marked stale.
 */
const FIELD =
  'io-focus-field border-io-stroke bg-io-card text-io-ink rounded-io-ctl h-io-field min-w-0 border px-3 text-[13px] tabular-nums'
const QTY = /^\d+(\.\d{1,4})?$/

type Edit =
  | { kind: 'change_quantity'; lineId: string; qty: string }
  | { kind: 'spec_update'; lineId: string; specNotes: string }
  | { kind: 'drop_lines'; lineId: string }
  | { kind: 'add_lines'; tradeGroupId: string; description: string; qty: string; uom: string }

type Added = { tradeGroupId: string; description: string; qty: string; uom: string }

export default function ChangeLinesForm({ f, enquiryRef }: { f: Form; enquiryRef: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [qty, setQty] = useState<Record<string, string>>({})
  const [spec, setSpec] = useState<Record<string, string>>({})
  const [drop, setDrop] = useState<Record<string, boolean>>({})
  const [added, setAdded] = useState<Added[]>([])

  const edits: Edit[] = []
  let bad: string | null = null
  for (const l of f.lines) {
    if (drop[l.id]) {
      edits.push({ kind: 'drop_lines', lineId: l.id })
      continue
    }
    const q = qty[l.id]?.trim()
    if (q !== undefined && q !== '' && Number(q) !== Number(l.qty)) {
      if (!QTY.test(q) || Number(q) <= 0) bad = `Line ${l.no}: use a quantity such as 30 or 2.5.`
      else edits.push({ kind: 'change_quantity', lineId: l.id, qty: q })
    }
    const s = spec[l.id]?.trim()
    if (s && s !== (l.specNotes ?? '').trim())
      edits.push({ kind: 'spec_update', lineId: l.id, specNotes: s })
  }
  for (const [i, a] of added.entries()) {
    if (!a.description.trim() && !a.qty.trim()) continue
    if (a.description.trim().length < 2) bad = `New line ${i + 1}: describe it.`
    else if (!QTY.test(a.qty.trim()) || Number(a.qty) <= 0)
      bad = `New line ${i + 1}: use a quantity such as 30 or 2.5.`
    else if (!a.tradeGroupId) bad = `New line ${i + 1}: choose its group.`
    else
      edits.push({
        kind: 'add_lines',
        tradeGroupId: a.tradeGroupId,
        description: a.description.trim(),
        qty: a.qty.trim(),
        uom: a.uom.trim() || 'pcs',
      })
  }

  const back = `/enquiries/${enquiryRef}/lines` as Route
  return (
    <form
      data-built="change-lines"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (bad || !edits.length) return
        start(async () => {
          const r = await changeLinesAction({ enquiryId: f.enquiryId, enquiryRef, edits })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else {
            toast({
              kind: 'success',
              title: `${r.data.changed} change${r.data.changed === 1 ? '' : 's'} saved · suppliers who need to hear get an RFQ update in Review`,
            })
            router.push(back)
          }
        })
      }}
    >
      <div className="bg-io-card border-io-line rounded-io-card overflow-hidden border">
        <table className="w-full border-separate border-spacing-0 text-[12.5px]">
          <caption className="sr-only">Change the enquiry’s lines</caption>
          <thead>
            <tr className="bg-io-paper text-io-ink-3 text-left text-[10.5px] tracking-[0.1em] uppercase">
              <th className="border-io-line w-[40px] border-b px-3 py-2 font-medium">#</th>
              <th className="border-io-line border-b px-3 py-2 font-medium">Line</th>
              <th className="border-io-line w-[120px] border-b px-3 py-2 font-medium">Qty</th>
              <th className="border-io-line w-[260px] border-b px-3 py-2 font-medium">Spec note</th>
              <th className="border-io-line w-[70px] border-b px-3 py-2 font-medium">Drop</th>
            </tr>
          </thead>
          <tbody>
            {f.lines.map((l) => (
              <tr key={l.id} className={drop[l.id] ? 'text-io-ink-3 line-through' : undefined}>
                <td className="border-io-line-2 text-io-ink-3 border-b px-3 py-2">{l.no}</td>
                <td className="border-io-line-2 border-b px-3 py-2">{l.description}</td>
                <td className="border-io-line-2 border-b px-3 py-2">
                  <span className="flex items-center gap-1.5">
                    <input
                      aria-label={`Line ${l.no} quantity`}
                      inputMode="decimal"
                      className={`${FIELD} w-[72px]`}
                      disabled={!!drop[l.id]}
                      value={qty[l.id] ?? l.qty}
                      onChange={(e) => setQty((s) => ({ ...s, [l.id]: e.target.value }))}
                    />
                    <span className="text-io-ink-3">{l.uom}</span>
                  </span>
                </td>
                <td className="border-io-line-2 border-b px-3 py-2">
                  <input
                    aria-label={`Line ${l.no} spec note`}
                    className={`${FIELD} w-full`}
                    disabled={!!drop[l.id]}
                    value={spec[l.id] ?? l.specNotes ?? ''}
                    onChange={(e) => setSpec((s) => ({ ...s, [l.id]: e.target.value }))}
                  />
                </td>
                <td className="border-io-line-2 border-b px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label={`Drop line ${l.no}`}
                    className="io-focus"
                    checked={!!drop[l.id]}
                    onChange={(e) => setDrop((s) => ({ ...s, [l.id]: e.target.checked }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {f.groups.length ? (
        <section aria-label="Add lines" className="flex flex-col gap-2">
          {added.map((a, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <input
                aria-label={`New line ${i + 1} description`}
                placeholder="Description"
                className={`${FIELD} min-w-[280px] flex-1`}
                value={a.description}
                onChange={(e) =>
                  setAdded((s) =>
                    s.map((x, j) => (j === i ? { ...x, description: e.target.value } : x))
                  )
                }
              />
              <input
                aria-label={`New line ${i + 1} quantity`}
                placeholder="Qty"
                inputMode="decimal"
                className={`${FIELD} w-[72px]`}
                value={a.qty}
                onChange={(e) =>
                  setAdded((s) => s.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))
                }
              />
              <input
                aria-label={`New line ${i + 1} unit`}
                className={`${FIELD} w-[64px]`}
                value={a.uom}
                onChange={(e) =>
                  setAdded((s) => s.map((x, j) => (j === i ? { ...x, uom: e.target.value } : x)))
                }
              />
              <select
                aria-label={`New line ${i + 1} group`}
                className={FIELD}
                value={a.tradeGroupId}
                onChange={(e) =>
                  setAdded((s) =>
                    s.map((x, j) => (j === i ? { ...x, tradeGroupId: e.target.value } : x))
                  )
                }
              >
                {f.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setAdded((s) => s.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            </div>
          ))}
          <span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setAdded((s) => [
                  ...s,
                  { tradeGroupId: f.groups[0]!.id, description: '', qty: '', uom: 'pcs' },
                ])
              }
            >
              Add a line
            </Button>
          </span>
        </section>
      ) : (
        <p className="text-io-ink-3 m-0 text-[12px]">
          New lines join a trade group; this enquiry has none yet, so lines are added at intake.
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending || !!bad || !edits.length}>
          Save {edits.length ? `${edits.length} change${edits.length === 1 ? '' : 's'}` : 'changes'}
        </Button>
        <Button variant="secondary" onClick={() => router.push(back)}>
          Cancel
        </Button>
        {bad ? (
          <span role="alert" className="text-io-bad text-[12.5px]">
            {bad}
          </span>
        ) : null}
      </div>
    </form>
  )
}
