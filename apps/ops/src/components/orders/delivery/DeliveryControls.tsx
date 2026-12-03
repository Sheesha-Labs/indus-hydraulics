'use client'

import { Button, Checkbox, RadioGroup, Select } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  conditionAction,
  confirmPodAction,
  generateDnAction,
  startPodAction,
  trackingAction,
} from '../../../app/(console)/orders/[ref]/delivery/actions/delivery'

/** Board 45 · the Delivery tab's controls (S26-T02). */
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
  return { pending, message, run, setMessage, start, router }
}
const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null
const nowLocal = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

export function GenerateDn({ orderRef, shipmentId }: { orderRef: string; shipmentId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(() => generateDnAction({ orderRef, shipmentId }), 'Delivery note generated.')
        }
      >
        Generate delivery note
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function TrackingForm({ orderRef, shipmentId }: { orderRef: string; shipmentId: string }) {
  const { pending, message, run } = useRun()
  const [kind, setKind] = useState<
    'collected' | 'departed' | 'arrived' | 'customs_cleared' | 'out_for_delivery' | 'note'
  >('collected')
  const [at, setAt] = useState(nowLocal())
  const [location, setLocation] = useState('')
  const [text, setText] = useState('')
  const [visible, setVisible] = useState(false)
  return (
    <div className="flex flex-wrap items-end gap-2 text-[12.5px]">
      <Select
        inlineLabel="Event"
        value={kind}
        onChange={(e) => setKind(e.currentTarget.value as typeof kind)}
        options={[
          { value: 'collected', label: 'Collected' },
          { value: 'departed', label: 'Departed' },
          { value: 'arrived', label: 'Arrived' },
          { value: 'customs_cleared', label: 'Customs cleared' },
          { value: 'out_for_delivery', label: 'Out for delivery' },
          { value: 'note', label: 'Note' },
        ]}
      />
      <input
        type="datetime-local"
        aria-label="When"
        value={at}
        onChange={(e) => setAt(e.currentTarget.value)}
        className={`${field} tabular-nums`}
      />
      <input
        aria-label="Where"
        placeholder="Where"
        value={location}
        onChange={(e) => setLocation(e.currentTarget.value)}
        className={field}
      />
      <input
        aria-label="What the forwarder said"
        placeholder="What the forwarder said"
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        className={field}
      />
      <Checkbox
        label="Show the client"
        checked={visible}
        onChange={(e) => setVisible(e.currentTarget.checked)}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !at}
        onClick={() =>
          run(
            () =>
              trackingAction({
                orderRef,
                shipmentId,
                at,
                kind,
                location: location || null,
                text: text || null,
                clientVisible: visible,
              }),
            'Added.'
          )
        }
      >
        Add event
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function PodUpload({ orderRef, shipmentId }: { orderRef: string; shipmentId: string }) {
  const { pending, message, setMessage, start, router } = useRun()
  const [file, setFile] = useState<File | null>(null)
  const [receivedBy, setReceivedBy] = useState('')
  const [signedAt, setSignedAt] = useState(nowLocal())
  const [stamp, setStamp] = useState(false)
  const upload = () =>
    start(async () => {
      if (!file) return
      setMessage(null)
      const s = await startPodAction({
        orderRef,
        shipmentId,
        filename: file.name,
        size: file.size,
        mime: file.type,
      })
      if (!s.success) return setMessage(s.error)
      const put = await fetch(s.data.uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'content-type': file.type },
      })
      if (!put.ok) return setMessage('The upload did not go through. Try again.')
      const c = await confirmPodAction({
        orderRef,
        shipmentId,
        key: s.data.key,
        filename: file.name,
        receivedBy,
        signedAt,
        stampPresent: stamp,
      })
      if (!c.success) return setMessage(c.error)
      setMessage('Signed copy recorded.')
      router.refresh()
    })
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <input
        type="file"
        accept="image/png,image/jpeg"
        aria-label="Photo of the signed delivery note"
        onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)}
      />
      <label className="flex flex-col gap-1">
        Received by (as written)
        <input
          value={receivedBy}
          onChange={(e) => setReceivedBy(e.currentTarget.value)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        Signed
        <input
          type="datetime-local"
          value={signedAt}
          onChange={(e) => setSignedAt(e.currentTarget.value)}
          className={`${field} tabular-nums`}
        />
      </label>
      <Checkbox
        label="Company stamp on the copy"
        checked={stamp}
        onChange={(e) => setStamp(e.currentTarget.checked)}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !file || receivedBy.trim().length < 2}
        onClick={upload}
      >
        Upload signed copy
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function Condition({
  orderRef,
  shipmentId,
  lines,
}: {
  orderRef: string
  shipmentId: string
  lines: Array<{ orderLineId: string; lineNo: number; description: string; qty: number }>
}) {
  const { pending, message, run } = useRun()
  const [condition, setCondition] = useState<
    'accepted_in_full' | 'accepted_with_remarks' | 'partial'
  >('accepted_in_full')
  const [remarks, setRemarks] = useState<
    Record<string, { kind: 'damage' | 'shortage' | 'other'; qty: string; note: string }>
  >({})
  const list = Object.entries(remarks)
    .filter(([, r]) => r.note.trim().length >= 2)
    .map(([orderLineId, r]) => ({
      orderLineId,
      kind: r.kind,
      qty: r.qty ? Number(r.qty) : null,
      note: r.note.trim(),
    }))
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <RadioGroup
        name={`condition-${shipmentId}`}
        legend="Condition"
        hideLegend
        value={condition}
        onValueChange={setCondition}
        options={[
          { value: 'accepted_in_full', label: 'Accepted in full' },
          { value: 'accepted_with_remarks', label: 'Accepted with remarks' },
          { value: 'partial', label: 'Partly delivered' },
        ]}
      />
      {condition !== 'accepted_in_full'
        ? lines.map((l) => {
            const r = remarks[l.orderLineId] ?? {
              kind: condition === 'partial' ? ('shortage' as const) : ('damage' as const),
              qty: '',
              note: '',
            }
            const set = (p: Partial<typeof r>) =>
              setRemarks((x) => ({ ...x, [l.orderLineId]: { ...r, ...p } }))
            return (
              <div key={l.orderLineId} className="flex flex-wrap items-center gap-2">
                <span className="tabular-nums">#{l.lineNo}</span>
                <Select
                  inlineLabel="Remark"
                  value={r.kind}
                  onChange={(e) => set({ kind: e.currentTarget.value as typeof r.kind })}
                  options={[
                    { value: 'damage', label: 'Damage' },
                    { value: 'shortage', label: 'Shortage' },
                    { value: 'other', label: 'Other' },
                  ]}
                />
                <input
                  aria-label={`Quantity on line ${l.lineNo}`}
                  inputMode="numeric"
                  value={r.qty}
                  onChange={(e) => set({ qty: e.currentTarget.value.replace(/[^\d.]/g, '') })}
                  className={`${field} w-16 tabular-nums`}
                />
                <input
                  aria-label={`What was wrong on line ${l.lineNo}`}
                  value={r.note}
                  onChange={(e) => set({ note: e.currentTarget.value })}
                  className={field}
                />
              </div>
            )
          })
        : null}
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || (condition !== 'accepted_in_full' && !list.length)}
        onClick={() =>
          run(
            () =>
              conditionAction({
                orderRef,
                shipmentId,
                condition,
                remarks: condition === 'accepted_in_full' ? [] : list,
              }),
            'Recorded.'
          )
        }
      >
        Record condition
      </Button>
      <Msg m={message} />
    </div>
  )
}
