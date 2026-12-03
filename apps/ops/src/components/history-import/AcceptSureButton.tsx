'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { acceptImportCandidatesAction } from '../../app/(console)/history-import/actions/review'

/** "Accept n Sure" (boards 118–120): Sure rows only, over 500 continued in the background. The one primary. */
export default function AcceptSureButton({
  jobId,
  entity,
  count,
}: {
  jobId: string
  entity: 'company' | 'enquiry' | 'part'
  count: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="flex items-center gap-3">
      {error ? (
        <span role="alert" className="text-io-bad text-[12.5px]">
          {error}
        </span>
      ) : null}
      <Button
        variant="primary"
        disabled={pending || count === 0}
        onClick={() =>
          start(async () => {
            const r = await acceptImportCandidatesAction({ jobId, entity })
            setError(r.success ? null : r.error)
            router.refresh()
          })
        }
      >
        Accept {count.toLocaleString('en-US')} Sure
      </Button>
    </span>
  )
}
