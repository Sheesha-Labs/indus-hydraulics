'use client'

import type { SearchParams } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { Button } from '@indus/ops-ui/controls'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  deleteSavedSearchAction,
  renameSavedSearchAction,
  reorderSavedSearchesAction,
  saveSearchAction,
} from '../../app/(console)/search/actions/saved'
import type { SavedSearchRow } from '../../data/search'

const FIELD =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field text-io-ink h-8 border px-2 text-[13px]'

/** "Save search" for the header (secondary: board 209 has no primary). */
export function SaveSearch({ params, defaultName }: { params: SearchParams; defaultName: string }) {
  const router = useRouter()
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState(defaultName)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!naming)
    return (
      <Button variant="secondary" onClick={() => setNaming(true)}>
        Save search
      </Button>
    )
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const r = await saveSearchAction({ name, params })
          if (r.success) {
            setNaming(false)
            router.refresh()
          } else setError(r.error)
        })
      }}
    >
      <input
        aria-label="Name this search"
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
        className={FIELD}
        maxLength={80}
      />
      <Button variant="secondary" size="sm" type="submit" disabled={pending}>
        Save
      </Button>
      {error ? (
        <span role="alert" className="text-io-bad text-[12px]">
          {error}
        </span>
      ) : null}
    </form>
  )
}

/** Board 209's "Saved searches" card: open, rename, delete, and move up or down. */
export default function SavedSearches({ rows }: { rows: SavedSearchRow[] }) {
  const router = useRouter()
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [pending, start] = useTransition()
  const run = (fn: () => Promise<{ success: boolean }>) =>
    start(async () => {
      await fn()
      router.refresh()
    })
  const move = (i: number, by: -1 | 1) => {
    const ids = rows.map((r) => r.id)
    const j = i + by
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
    run(() => reorderSavedSearchesAction({ ids }))
  }
  return (
    <Card title="Saved searches" titleAs="h2">
      {rows.length === 0 ? (
        <p className="text-io-ink-3 m-0 text-[12.5px]">
          Save a search to come back to it. It reruns exactly, without asking again.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[13px]">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center gap-1">
              {editing === r.id ? (
                <form
                  className="flex flex-1 items-center gap-1"
                  onSubmit={(e) => {
                    e.preventDefault()
                    setEditing(null)
                    run(() => renameSavedSearchAction({ id: r.id, name }))
                  }}
                >
                  <input
                    aria-label={`Rename ${r.name}`}
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                    className={`${FIELD} min-w-0 flex-1`}
                  />
                  <Button size="xs" variant="secondary" type="submit" disabled={pending}>
                    Save
                  </Button>
                </form>
              ) : (
                <Link
                  href={r.href as Route}
                  className="io-focus rounded-io-tag text-io-accent min-w-0 flex-1 truncate"
                >
                  {r.name}
                </Link>
              )}
              <Button
                size="xs"
                variant="ghost"
                aria-label={`Move ${r.name} up`}
                disabled={pending || i === 0}
                onClick={() => move(i, -1)}
              >
                ↑
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`Move ${r.name} down`}
                disabled={pending || i === rows.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`Rename ${r.name}`}
                onClick={() => {
                  setEditing(r.id)
                  setName(r.name)
                }}
              >
                Rename
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`Delete ${r.name}`}
                disabled={pending}
                onClick={() => run(() => deleteSavedSearchAction({ id: r.id }))}
              >
                Delete
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
