'use client'

import { useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { retryImportStageAction } from '../../app/(console)/history-import/actions/progress'
import type { ImportProgressData } from '../../data/history-import'

/** Board 117 · errors per source, in plain words, never a provider's message; Retry stage per row. */
const STAGE_OF: Record<string, string> = {
  mail: 'reading_mail',
  zoho: 'matching_zoho',
  legacy: 'finding_enquiries',
  files: 'reading_attachments',
}

export default function SourceErrors({
  jobId,
  errors,
}: {
  jobId: string
  errors: ImportProgressData['errors']
}) {
  const [pending, start] = useTransition()
  if (!errors.length) return null
  return (
    <table className="border-io-line bg-io-card rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
      <caption className="io-eyebrow px-4.5 pt-3 text-left">Errors</caption>
      <thead>
        <tr className="text-io-ink-3 text-left">
          <th className="px-4.5 py-2 font-normal">Source</th>
          <th className="px-2 py-2 font-normal">Errors</th>
          <th className="px-2 py-2 font-normal">Last error</th>
          <th className="px-4.5 py-2" />
        </tr>
      </thead>
      <tbody>
        {errors.map((e) => (
          <tr key={e.source}>
            <td className="border-io-line border-t px-4.5 py-2">{e.source}</td>
            <td className="border-io-line border-t px-2 py-2 tabular-nums">{e.count}</td>
            <td className="border-io-line border-t px-2 py-2">{e.last}</td>
            <td className="border-io-line border-t px-4.5 py-2 text-right">
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  start(
                    async () =>
                      void (await retryImportStageAction({
                        jobId,
                        stage: STAGE_OF[e.source] ?? e.source,
                      }))
                  )
                }
              >
                Retry stage
              </Button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
