'use client'

import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { startLegacyDeltaAction } from '../../../app/(console)/history-import/actions/summary'

/**
 * Cutover step 3 (S21-T02): the final read of the old admin before its allocators are frozen. Creates a legacy
 * delta import chained to the last one (earlier decisions kept) and opens History import to start and review it.
 */
export default function LegacyDeltaButton() {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null)
            const r = await startLegacyDeltaAction({})
            if (!r.success) setError(r.error)
          })
        }
      >
        Read the old admin once more
      </Button>
      {error ? (
        <span role="alert" className="text-io-bad text-[12.5px]">
          {error}
        </span>
      ) : null}
    </>
  )
}
