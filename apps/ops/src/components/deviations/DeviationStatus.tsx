'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Menu } from '@indus/ops-ui/overlay'
import { Chip } from '@indus/ops-ui/status'
import {
  askClientAction,
  setDeviationStatusAction,
} from '../../app/(console)/enquiries/[ref]/deviations/actions/deviations'

/**
 * Board 150's status cell: the chip as drawn, which opens the four decisions (Accepted · Ask client · Excluded ·
 * No deviation). Ask client also drafts the #7 question in the client's thread.
 */
export default function DeviationStatus({
  enquiryRef,
  id,
  no,
  label,
  tone,
  canDecide,
}: {
  enquiryRef: string
  id: string
  no: number
  label: string
  tone: 'ok' | 'warn' | 'n' | 'acc'
  canDecide: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn()
      if (r.success) {
        setError(null)
        router.refresh()
      } else setError(r.error ?? 'It did not work.')
    })
  const set = (status: 'accepted' | 'excluded' | 'no_deviation') =>
    run(() => setDeviationStatusAction({ enquiryRef, id, status }))
  if (!canDecide) return <Chip tone={tone} label={label} />
  return (
    <span className="inline-flex items-center gap-2">
      <Menu
        trigger={
          <button
            type="button"
            disabled={pending}
            aria-label={`${label}: change the decision on line ${no}`}
            className="io-focus rounded-io-pill"
          >
            <Chip tone={tone} label={label} />
          </button>
        }
        items={[
          { type: 'item', label: 'Accepted', onSelect: () => set('accepted') },
          {
            type: 'item',
            label: 'Ask client',
            onSelect: () => run(() => askClientAction({ enquiryRef, ids: [id] })),
          },
          { type: 'item', label: 'Excluded', onSelect: () => set('excluded') },
          { type: 'item', label: 'No deviation', onSelect: () => set('no_deviation') },
        ]}
      />
      {error ? <span className="text-io-bad text-[11.5px]">{error}</span> : null}
    </span>
  )
}
