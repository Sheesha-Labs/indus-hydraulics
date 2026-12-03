'use client'

import { Card } from '@indus/ops-ui/card'
import { Button } from '@indus/ops-ui/controls'
import { useState, useTransition } from 'react'
import { rebuildSearchIndexAction } from '../../app/(console)/settings/privacy/actions/search'
import type { IndexHealthRow } from '../../server/search/index-health'

/** Settings › Data (S31-T01): the search index's health and, for the Owner, "Rebuild search index". */
export default function SearchIndexCard({
  rows,
  canRebuild,
}: {
  rows: IndexHealthRow[]
  canRebuild: boolean
}) {
  const [pending, start] = useTransition()
  const [note, setNote] = useState<string | null>(null)
  const off = rows.filter((r) => r.missing || r.orphaned)
  return (
    <Card title="Search index" titleAs="h2">
      <div className="flex flex-col gap-2 text-[13px]" data-built="search-index">
        <p className="text-io-ink-2 m-0">
          {off.length === 0
            ? 'Every record is searchable.'
            : off
                .map(
                  (r) => `${r.kind.replace('_', ' ')}: ${r.missing} missing, ${r.orphaned} stale`
                )
                .join(' · ')}
        </p>
        {canRebuild ? (
          <span className="flex items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await rebuildSearchIndexAction({})
                  setNote(
                    r.success
                      ? 'Rebuilding in the background. Reload this page to see it catch up.'
                      : r.error
                  )
                })
              }
            >
              Rebuild search index
            </Button>
            {note ? <span className="text-io-ink-3 text-[12px]">{note}</span> : null}
          </span>
        ) : null}
      </div>
    </Card>
  )
}
