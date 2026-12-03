'use client'

import { RadioGroup } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { setPartialPreferenceAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/partial'

type Pref = 'supplementary' | 'revision' | 'ask_each_time'

/** Board 158 · how the client takes the rest: Revision R2 · Supplementary quotation · Ask each time (kept per client). */
export default function FollowUpPreference({
  enquiryRef,
  clientId,
  value,
}: {
  enquiryRef: string
  clientId: string
  value: Pref
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [v, setV] = useState<Pref>(value)
  return (
    <RadioGroup
      name="partial-follow-up"
      legend="The rest follows as"
      value={v}
      onValueChange={(next) => {
        if (pending) return
        const p = next as Pref
        setV(p)
        start(async () => {
          const r = await setPartialPreferenceAction({ enquiryRef, clientId, preference: p })
          if (!r.success) setV(value)
          router.refresh()
        })
      }}
      options={[
        {
          value: 'supplementary',
          label: 'Supplementary quotation',
          sub: 'A new number, only the lines to follow (default)',
        },
        { value: 'revision', label: 'Revision R2', sub: 'All lines again on one document' },
        { value: 'ask_each_time', label: 'Ask each time' },
      ]}
    />
  )
}
