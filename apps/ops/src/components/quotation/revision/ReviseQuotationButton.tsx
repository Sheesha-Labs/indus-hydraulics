'use client'

import { Button, Select } from '@indus/ops-ui/controls'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { draftRevisionAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/revision'
import { REASON_LABEL } from './RevisionSettings'

/** Board 159's entry on a sent quotation: draft R<n> for a reason (a discount, an alternative, a correction). */
type Reason = keyof typeof REASON_LABEL

export default function ReviseQuotationButton({
  enquiryRef,
  quotationId,
}: {
  enquiryRef: string
  quotationId: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [reason, setReason] = useState<Reason>('discount')
  const [message, setMessage] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Select
          aria-label="Reason for revision"
          value={reason}
          onChange={(e) => setReason(e.currentTarget.value as Reason)}
          options={(['discount', 'alternative', 'correction', 'other'] as const).map((v) => ({
            value: v,
            label: REASON_LABEL[v],
          }))}
        />
        <Button
          variant="secondary"
          size="sm"
          busy={pending}
          disabled={pending}
          onClick={() =>
            start(async () => {
              setMessage(null)
              const r = await draftRevisionAction({ enquiryRef, quotationId, reason, note: null })
              if (!r.success) return setMessage(r.error)
              router.push(`/enquiries/${enquiryRef}/quotation/${r.data.label}` as Route)
            })
          }
        >
          Draft revision
        </Button>
      </div>
      {message ? (
        <p role="alert" className="text-io-bad m-0 text-[12px]">
          {message}
        </p>
      ) : null}
    </div>
  )
}
