import { Segmented } from '@indus/ops-ui/controls'
import { SignoffTag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import HelpContentEditor from '../../../../components/settings/HelpContentEditor'
import {
  getHelpContentRows,
  HELP_KINDS,
  type HelpKind,
} from '../../../../data/settings-help-content'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Settings › Help and tips (S35-T05, T7 settings form): the how-tos, guided tips and empty-state copy the console
 * shows, each editable by the Owner and confirmed on save; changes reach Help, tips and empty states without a
 * deploy. A Helper reads. ?kind= picks the list, ?article= the row.
 */
const LABEL: Record<HelpKind, string> = {
  how_to: 'How-tos',
  tip: 'Tips',
  empty_state: 'Empty states',
}

export default async function SettingsHelpContentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/settings/help-content'))
  const sp = await searchParams
  const kind: HelpKind = (HELP_KINDS as readonly string[]).includes(String(sp.kind))
    ? (sp.kind as HelpKind)
    : 'how_to'
  const rows = await getHelpContentRows(kind)
  const selected = rows.find((r) => r.slug === sp.article) ?? rows[0] ?? null
  const href = (k: HelpKind, article?: string) =>
    `/settings/help-content?kind=${k}${article ? `&article=${encodeURIComponent(article)}` : ''}` as Route
  return (
    <div data-built="settings-help-content" className="flex flex-col gap-4">
      <Segmented
        aria-label="Kind of help"
        value={kind}
        options={HELP_KINDS.map((k) => ({ value: k, label: LABEL[k] }))}
        hrefFor={(k) => href(k)}
      />
      <div className="grid grid-cols-[260px_minmax(0,1fr)] items-start gap-4">
        <nav
          aria-label={LABEL[kind]}
          className="rounded-io-card border-io-line bg-io-card flex max-h-[70vh] flex-col overflow-y-auto border py-2"
        >
          {rows.map((r) => (
            <Link
              key={r.slug}
              id={r.slug}
              href={href(kind, r.slug)}
              aria-current={r.slug === selected?.slug ? 'page' : undefined}
              className="io-focus aria-[current=page]:bg-io-accent-tint aria-[current=page]:text-io-accent flex items-center justify-between gap-2 px-4 py-1.5 text-[13px]"
            >
              <span className="min-w-0 truncate">{r.title}</span>
              {r.awaiting ? <SignoffTag /> : null}
            </Link>
          ))}
        </nav>
        {selected ? (
          <HelpContentEditor
            key={`${selected.slug}:${selected.version}`}
            a={selected}
            canEdit={user.role === 'owner'}
          />
        ) : (
          <p className="text-io-ink-3 m-0 text-[13px]">No {LABEL[kind].toLowerCase()} yet.</p>
        )}
      </div>
    </div>
  )
}
