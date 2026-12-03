'use client'

import { Select } from '@indus/ops-ui/controls'
import { useState, useTransition } from 'react'
import { decidePoDifferenceAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/po-check'

/** Board 69 · RESOLUTION: the decision menu for one difference (Accept · Query client · Owner decision · Ours applies). */
type D = 'accept' | 'ask_client' | 'owner_decision' | 'ours_applies' | 'reject'
const LABEL: Record<D, string> = {
  accept: 'Accept',
  ask_client: 'Query client',
  owner_decision: 'Owner decision',
  ours_applies: 'Ours applies',
  reject: 'Reject',
}

export default function PoDecision({
  enquiryRef,
  poCheckId,
  diffKey,
  value,
  suggestion,
  isOwner,
  options,
}: {
  enquiryRef: string
  poCheckId: string
  diffKey: string
  value: D | null
  suggestion: D
  isOwner: boolean
  options: readonly D[]
}) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const ownerOnly = value === 'owner_decision' && !isOwner
  return (
    <div className="flex flex-col gap-1">
      <Select
        aria-label={`Resolution for ${diffKey}`}
        value={value ?? ''}
        disabled={pending || ownerOnly}
        onChange={(e) => {
          const d = e.currentTarget.value as D
          if (!d) return
          start(async () => {
            setError(null)
            const r = await decidePoDifferenceAction({
              enquiryRef,
              poCheckId,
              key: diffKey,
              decision: d,
            })
            if (!r.success) setError(r.error)
          })
        }}
        options={[
          { value: '', label: `Choose · suggested ${LABEL[suggestion].toLowerCase()}` },
          ...options.map((o) => ({ value: o, label: LABEL[o] })),
        ]}
      />
      {ownerOnly ? <span className="text-io-ink-3 text-[11.5px]">Waits for the Owner</span> : null}
      {error ? (
        <span role="alert" className="text-io-bad text-[11.5px]">
          {error}
        </span>
      ) : null}
    </div>
  )
}
