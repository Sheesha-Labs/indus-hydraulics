import {
  EMPTY_KEYS,
  emptyCopy,
  emptySlug,
  fillRoute,
  type EmptyKey,
  type EmptyStateAction,
} from '@indus/ops-core'
import { EmptyState, StateActionLink, type HeadingLevel } from '@indus/ops-ui/states'
import type { Route } from 'next'
import Link from 'next/link'
import { getHelpContent } from '../../server/help/content'
import { NewClientButton } from '../directory/DirectoryEditors'
import { OpenCommandButton, OpenHelpButton } from './EmptyActions'

/**
 * The empty state of one list page or record tab (S35-T02, board 225): the copy is the `help_article` row
 * `empty.<key>` (Owner-editable, awaiting sign-off), falling back to the registry; the action is the registry's.
 * Record pages pass the route values (`{ ref }`) the action needs. Filtered-to-empty is NOT this: it is
 * InlineState "No … match these filters".
 */
export interface ListEmptyProps {
  k: EmptyKey
  vars?: Readonly<Record<string, string>>
  /** The empty state's button is the page's only primary when the page has none of its own. */
  primary?: boolean
  align?: 'left' | 'center'
  /** Drawn inside another frame (a table's empty slot). */
  bare?: boolean
  headingLevel?: HeadingLevel
  className?: string
}

function Action({
  a,
  vars,
  primary,
}: {
  a: EmptyStateAction
  vars: Readonly<Record<string, string>>
  primary: boolean
}) {
  if ('href' in a)
    return <StateActionLink label={a.label} href={fillRoute(a.href, vars)} primary={primary} />
  if ('help' in a) return <OpenHelpButton label={a.label} slug={a.help} />
  if ('command' in a) return <OpenCommandButton label={a.label} />
  return <NewClientButton label={a.label} inState />
}

export default async function ListEmpty({
  k,
  vars = {},
  primary = false,
  align,
  bare,
  headingLevel,
  className,
}: ListEmptyProps) {
  const entry = EMPTY_KEYS[k] as (typeof EMPTY_KEYS)[EmptyKey] & {
    action: EmptyStateAction | null
    link?: { label: string; href: string }
    positive?: boolean
  }
  const copy = emptyCopy(k, (await getHelpContent()).emptyStates[emptySlug(k)])
  if (!copy.fromDb && process.env.NODE_ENV === 'development')
    console.warn(`empty state ${k}: no help_article row, using the fallback`)
  const actions =
    entry.action || entry.link ? (
      <>
        {entry.action ? <Action a={entry.action} vars={vars} primary={primary} /> : null}
        {entry.link ? (
          <Link
            href={fillRoute(entry.link.href, vars) as Route}
            className="text-io-accent io-focus rounded-io-tag self-center text-[12.5px]"
          >
            {entry.link.label}
          </Link>
        ) : null}
      </>
    ) : null
  return (
    <div data-empty={k} className="min-w-0">
      <EmptyState
        mark="IH"
        title={copy.title}
        text={copy.text}
        actions={actions}
        {...(entry.positive ? { positive: true } : {})}
        {...(align ? { align } : {})}
        {...(bare ? { bare } : {})}
        {...(headingLevel ? { headingLevel } : {})}
        {...(className ? { className } : {})}
      />
    </div>
  )
}
