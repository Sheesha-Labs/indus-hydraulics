'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { setRequirementStatusAction } from '../../app/(console)/enquiries/[ref]/tender/actions/requirements'

const OPTIONS = [
  ['ready', 'Ready'],
  ['in_progress', 'In progress'],
  ['missing', 'Missing'],
  ['not_applicable', 'N/A'],
] as const

/** A requirement's status (board 173). N/A asks why before it saves. */
export default function RequirementStatusControl({
  enquiryRef,
  requirementId,
  status,
  label,
}: {
  enquiryRef: string
  requirementId: string
  status: (typeof OPTIONS)[number][0]
  label: string
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const save = (next: (typeof OPTIONS)[number][0], why: string | null) =>
    start(async () => {
      const r = await setRequirementStatusAction({
        enquiryRef,
        requirementId,
        status: next,
        note: why,
      })
      if (!r.success) toast({ kind: 'error', title: r.error })
      else {
        setAsking(false)
        setNote('')
        router.refresh()
      }
    })
  return (
    <span className="flex items-center gap-1.5">
      <select
        aria-label={`Status: ${label}`}
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-7 border px-1.5 text-[12px]"
        value={asking ? 'not_applicable' : status}
        disabled={pending}
        onChange={(e) => {
          const v = e.target.value as (typeof OPTIONS)[number][0]
          if (v === 'not_applicable') setAsking(true)
          else save(v, null)
        }}
      >
        {OPTIONS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {asking ? (
        <>
          <input
            aria-label="Why it does not apply"
            placeholder="Why it does not apply"
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-7 w-44 border px-2 text-[12px]"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button
            size="xs"
            disabled={pending || note.trim().length < 3}
            onClick={() => save('not_applicable', note)}
          >
            Save
          </Button>
        </>
      ) : null}
    </span>
  )
}
