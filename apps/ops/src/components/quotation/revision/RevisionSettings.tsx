'use client'

import { Button, Checkbox, Select } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { updateRevisionAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/revision'

/** Board 159 · the right column on a draft revision: reason, note and the "Changes from" switch. */
export const REASON_LABEL = {
  discount: 'Client asked for a discount',
  quantities: 'Quantities',
  alternative: 'Alternative',
  price_to_follow_added: 'Price to follow added',
  correction: 'Correction',
  client_revision: 'Client revision',
  other: 'Other',
} as const
type Reason = keyof typeof REASON_LABEL

export default function RevisionSettings({
  enquiryRef,
  quotationId,
  rev,
  reason,
  note,
  printChangesNote,
  previous,
}: {
  enquiryRef: string
  quotationId: string
  rev: string
  reason: Reason
  note: string | null
  printChangesNote: boolean
  previous: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [r, setR] = useState<Reason>(reason)
  const [n, setN] = useState(note ?? '')
  const [print, setPrint] = useState(printChangesNote)
  const [message, setMessage] = useState<string | null>(null)
  const dirty = r !== reason || n !== (note ?? '') || print !== printChangesNote
  return (
    <form
      aria-label="Revision"
      className="flex flex-col gap-3"
      onSubmit={(ev) => {
        ev.preventDefault()
        start(async () => {
          setMessage(null)
          const out = await updateRevisionAction({
            enquiryRef,
            quotationId,
            rev,
            reason: r,
            note: n.trim() || null,
            printChangesNote: print,
          })
          if (!out.success) return setMessage(out.error)
          setMessage('Saved.')
          router.refresh()
        })
      }}
    >
      <div className="flex flex-col gap-1.5 text-[12.5px]">
        <span aria-hidden="true">Reason for revision</span>
        <Select
          aria-label="Reason for revision"
          size="md"
          value={r}
          onChange={(e) => setR(e.currentTarget.value as Reason)}
          options={Object.entries(REASON_LABEL).map(([value, label]) => ({
            value: value as Reason,
            label,
          }))}
        />
      </div>
      <label className="flex flex-col gap-1.5 text-[12.5px]">
        Note (internal)
        <textarea
          rows={2}
          value={n}
          onChange={(e) => setN(e.currentTarget.value)}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[13px]"
        />
      </label>
      <Checkbox
        checked={print}
        onChange={(e) => setPrint(e.currentTarget.checked)}
        label={`Print as “Changes from ${previous}” note on the quotation`}
      />
      <div className="flex items-center justify-end gap-3">
        {message ? <output className="text-io-ink-2 text-[12.5px]">{message}</output> : null}
        <Button type="submit" variant="secondary" busy={pending} disabled={pending || !dirty}>
          Save
        </Button>
      </div>
    </form>
  )
}
