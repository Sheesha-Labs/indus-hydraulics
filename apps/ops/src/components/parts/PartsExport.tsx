'use client'

import { Button } from '@indus/ops-ui/controls'
import { useState, useTransition } from 'react'
import { exportPartsAction } from '../../app/(console)/parts/actions/export'

/** Board 162 · Export the current view as CSV (secondary; the page has no primary). */
export default function PartsExport({
  q,
  view,
}: {
  q: string | undefined
  view: 'all' | 'asked_often_not_on_website' | 'asked_often_never_won' | 'price_rising'
}) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <span className="flex items-center gap-2">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMessage(null)
            const r = await exportPartsAction({ ...(q ? { q } : {}), view })
            if (!r.success) return setMessage(r.error)
            const url = URL.createObjectURL(new Blob([r.data.csv], { type: 'text/csv' }))
            const a = document.createElement('a')
            a.href = url
            a.download = `parts-${view}.csv`
            a.click()
            URL.revokeObjectURL(url)
          })
        }
      >
        Export
      </Button>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </span>
  )
}
