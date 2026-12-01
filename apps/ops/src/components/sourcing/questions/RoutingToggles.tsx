'use client'

import { Toggle } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { setQuestionRoutingAction } from '../../../app/(console)/enquiries/[ref]/questions/actions/supplier-questions'
import type { QuestionRouting } from '../../../server/sourcing/supplier-questions'

/** Board 64 · Routing: three toggles stored per enquiry, saved against the value shown (S14-T05). */
const ROWS: Array<{ key: keyof QuestionRouting; label: string }> = [
  { key: 'answerFromEnquiry', label: 'Answer from the enquiry when the answer is already there' },
  { key: 'waitForClient', label: 'Wait for the client before sharing' },
  { key: 'shareWithAllOnLine', label: 'Share answers with all suppliers on the line' },
]

export default function RoutingToggles({
  enquiryId,
  enquiryRef,
  routing,
}: {
  enquiryId: string
  enquiryRef: string
  routing: QuestionRouting
}) {
  const router = useRouter()
  const [value, setValue] = useState(routing)
  const [error, setError] = useState<string | null>(null)
  const [, start] = useTransition()
  const flip = (key: keyof QuestionRouting, on: boolean) => {
    const expected = value
    const next = { ...value, [key]: on }
    setValue(next)
    start(async () => {
      const r = await setQuestionRoutingAction({ enquiryId, enquiryRef, expected, next })
      if (!r.success) {
        setValue(expected)
        setError(r.error)
      } else {
        setError(null)
        router.refresh()
      }
    })
  }
  return (
    <div className="flex flex-col gap-2.5" data-part="question-routing">
      {ROWS.map((r) => (
        <Toggle
          key={r.key}
          checked={value[r.key]}
          onCheckedChange={(v) => flip(r.key, v)}
          label={r.label}
        />
      ))}
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[12px]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
