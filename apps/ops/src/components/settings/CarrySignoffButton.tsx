'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'
import { carrySignoffAction } from '../../app/(console)/settings/actions/settings'

const FIELD =
  'io-focus-field border-io-stroke bg-io-card text-io-ink rounded-io-ctl h-io-field min-w-0 border px-3 text-[13px]'

/**
 * S37-T06 · "Carry…" on an awaiting value (Owner): opens an inline row asking why and when to look again (at most
 * 180 days ahead); the default stays in use and leaves the awaiting list.
 */
export default function CarrySignoffButton({
  sourceTable,
  rowKey,
  label,
  defaultReviewOn,
}: {
  sourceTable: string
  rowKey: string
  label: string
  defaultReviewOn: string
}) {
  const { toast } = useToast()
  const router = useRouter()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [reviewOn, setReviewOn] = useState(defaultReviewOn)
  const [pending, start] = useTransition()
  if (!open)
    return (
      <Button variant="ghost" size="sm" aria-label={`Carry ${label}`} onClick={() => setOpen(true)}>
        Carry…
      </Button>
    )
  return (
    <form
      data-part="carry-form"
      className="col-span-full flex flex-wrap items-center gap-2 py-1"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const r = await carrySignoffAction({ sourceTable, rowKey, note, reviewOn })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else {
            setOpen(false)
            router.refresh()
          }
        })
      }}
    >
      <label htmlFor={`${id}-note`} className="text-io-ink-3 text-[12px]">
        Why carried
      </label>
      <input
        id={`${id}-note`}
        value={note}
        maxLength={300}
        required
        onChange={(e) => setNote(e.target.value)}
        className={`${FIELD} min-w-[260px] flex-1`}
      />
      <label htmlFor={`${id}-date`} className="text-io-ink-3 text-[12px]">
        Review on
      </label>
      <input
        id={`${id}-date`}
        type="date"
        value={reviewOn}
        required
        onChange={(e) => setReviewOn(e.target.value)}
        className={FIELD}
      />
      <Button type="submit" variant="secondary" size="sm" busy={pending}>
        Carry
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </form>
  )
}
