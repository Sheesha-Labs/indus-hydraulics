'use client'

import { Button } from '@indus/ops-ui/controls'
import { useState, useTransition } from 'react'
import { exportReportCsvAction } from '../../app/(console)/reports/actions/export-report-csv'

type Request = Parameters<typeof exportReportCsvAction>[0]

/** Report Export (secondary): the report's rows as a CSV download, masked for a Helper without margins. */
export default function ExportButton({ request }: { request: Request }) {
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
            const r = await exportReportCsvAction(request)
            if (!r.success) return setMessage(r.error)
            const url = URL.createObjectURL(
              new Blob([r.data.csv], { type: 'text/csv;charset=utf-8' })
            )
            const a = document.createElement('a')
            a.href = url
            a.download = r.data.filename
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
