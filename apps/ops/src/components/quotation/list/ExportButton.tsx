'use client'

import { Button } from '@indus/ops-ui/controls'
import { useState, useTransition } from 'react'
import { exportQuotationsAction } from '../../../app/(console)/quotations/actions/export'
import type { QuotationView } from '../../../data/quotations'

/** Board 160 · Export: downloads the visible view as a CSV file (secondary). */
export default function ExportButton({
  view,
  imported,
}: {
  view: QuotationView
  imported: boolean
}) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <span className="flex items-center gap-2">
      <Button
        variant="secondary"
        size="sm"
        busy={pending}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMessage(null)
            const r = await exportQuotationsAction({
              view,
              ...(imported ? { imported: '1' as const } : {}),
            })
            if (!r.success) return setMessage(r.error)
            const url = URL.createObjectURL(
              new Blob([r.data.csv], { type: 'text/csv;charset=utf-8' })
            )
            const a = document.createElement('a')
            a.href = url
            a.download = `quotations-${view}.csv`
            a.click()
            URL.revokeObjectURL(url)
          })
        }
      >
        Export
      </Button>
      {message ? (
        <span role="alert" className="text-io-bad text-[12px]">
          {message}
        </span>
      ) : null}
    </span>
  )
}
