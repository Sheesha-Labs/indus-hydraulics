import { Note } from '@indus/ops-ui/card'
import type { Route } from 'next'
import Link from 'next/link'
import { TipAnchor } from '@indus/ops-ui/overlay'

export interface InsightNoteProps {
  items: ReadonlyArray<{ text: string; evidenceId: string }>
  /** While the note is being written: the facts as plain sentences. */
  fallback?: readonly string[]
}

/**
 * A report insight (S33-T03): the model's sentences, each ending in Why? (its cited facts), or, while a note is being
 * prepared, the most significant facts computed by code. Never a number the facts do not hold.
 */
export default function InsightNote({ items, fallback }: InsightNoteProps) {
  if (items.length)
    return (
      <Note tone="plain" className="flex flex-col gap-1.5">
        {items.map((i) => (
          <p key={i.evidenceId} className="m-0">
            {i.text}{' '}
            <TipAnchor tipKey="why_link">
              <Link
                href={`/why/${i.evidenceId}` as Route}
                className="text-io-accent io-focus rounded-io-tag whitespace-nowrap"
                aria-label={`Why? ${i.text}`}
              >
                Why?
              </Link>
            </TipAnchor>
          </p>
        ))}
      </Note>
    )
  if (!fallback?.length) return null
  return (
    <Note tone="plain" title="Insights are being prepared ·" className="flex flex-col gap-1">
      {fallback.map((t) => (
        <span key={t} className="block">
          {t}
        </span>
      ))}
    </Note>
  )
}
