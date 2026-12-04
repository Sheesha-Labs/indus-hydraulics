import { Segmented } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { T1Index } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import PartsExport from '../../../components/parts/PartsExport'
import PartsTable from '../../../components/parts/PartsTable'
import {
  PART_VIEW_WORD,
  PART_VIEWS,
  partSuggestions,
  partsParams,
  searchParts,
  type PartView,
} from '../../../data/parts'
import { requireOpsUser } from '../../../lib/access'
import { signInFor } from '../../../lib/page-access'
import ListEmpty from '../../../components/states/ListEmpty'

/**
 * Board 162 · Parts (T1, S29-T01): search-first ("6316 C3 also matches 6316C3, 6316-C3, 6316-2RS-C3"), the saved
 * views with their counts, and the table of every part ever asked for with its aggregates. No primary: Export is
 * secondary. Two reads per request (the page and the counts).
 */
export default async function PartsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireOpsUser().catch(signInFor('/parts'))
  const sp = partsParams.parse(await searchParams)
  const view: PartView = sp.view ?? 'all'
  const page = await searchParts(sp)
  const suggestions = sp.q && !page.rows.length ? await partSuggestions(sp.q) : []
  const href = (patch: { q?: string | null; view?: string | null; cursor?: string | null }) => {
    const p = new URLSearchParams()
    const q = patch.q === undefined ? sp.q : patch.q
    const v = patch.view === undefined ? view : patch.view
    if (q) p.set('q', q)
    if (v && v !== 'all') p.set('view', v)
    if (patch.cursor) p.set('cursor', patch.cursor)
    const s = p.toString()
    return (s ? `/parts?${s}` : '/parts') as Route
  }
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Directory"
          title={`Parts · ${page.total.toLocaleString('en-US')}`}
          actions={<PartsExport q={sp.q} view={view} />}
          search={
            <form action="/parts" method="get" role="search" className="flex items-center gap-3">
              <input
                type="search"
                name="q"
                defaultValue={sp.q ?? ''}
                aria-label="Search parts"
                placeholder="Part number or description"
                className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-9 w-[360px] border px-3 text-[13px]"
              />
              {view !== 'all' ? <input type="hidden" name="view" value={view} /> : null}
              <span className="text-io-ink-3 text-[12px]">
                6316 C3 also matches 6316C3, 6316-C3, 6316-2RS-C3
              </span>
            </form>
          }
          filters={
            <Segmented
              aria-label="Saved views"
              value={view}
              options={PART_VIEWS.map((v) => ({
                value: v,
                label: PART_VIEW_WORD[v],
                count: page.counts[v],
              }))}
              hrefFor={(v) => href({ view: v, cursor: null })}
            />
          }
        />
      }
    >
      <div data-built="parts">
        <PartsTable
          page={page}
          nextHref={page.nextCursor ? href({ cursor: page.nextCursor }) : null}
          firstHref={sp.cursor ? href({ cursor: null }) : null}
          emptyState={sp.q || view !== 'all' ? undefined : <ListEmpty k="parts" />}
          empty={
            sp.q
              ? {
                  title: `No part matches “${sp.q}”`,
                  text: suggestions.length
                    ? `Did you mean ${suggestions.join(', ')}?`
                    : 'Try fewer characters, or search the description.',
                }
              : view !== 'all'
                ? { title: 'Nothing in this view', text: 'No part fits this view today.' }
                : {
                    title: 'No parts yet',
                    text: 'Parts appear here as enquiries come in.',
                  }
          }
        />
      </div>
    </T1Index>
  )
}
