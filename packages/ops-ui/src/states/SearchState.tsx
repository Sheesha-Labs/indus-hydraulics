import type { ReactNode } from 'react'
import StateBox, { type HeadingLevel } from './StateBox'

/**
 * States kit `SearchState` (board 211, S31-T05): what search says when it cannot simply list results. The app
 * passes the board's copy; the variant picks the mark and tone.
 *
 * - not_imported: a well-formed reference with no record ("ENQ-2025-0412 is not in Operations yet").
 * - no_results: nothing matched; "Did you mean …?".
 * - helper_restricted: rows carry hidden figures; the sentence says which.
 * - slow: attachments took too long; records and emails are shown.
 * - ai_unavailable: the question could not be answered; search results are shown instead.
 */
export type SearchStateVariant =
  'not_imported' | 'no_results' | 'helper_restricted' | 'slow' | 'ai_unavailable'

export interface SearchStateProps {
  variant: SearchStateVariant
  title: string
  text?: ReactNode
  /** One primary (the most useful next step) and secondaries. */
  actions?: ReactNode
  /** Results the state found on its own (history-import candidates, mail hits). */
  children?: ReactNode
  bare?: boolean
  headingLevel?: HeadingLevel
  className?: string
}

const LOOK: Record<SearchStateVariant, { tone: 'empty' | 'error' | 'offline'; mark: string }> = {
  not_imported: { tone: 'empty', mark: '↧' },
  no_results: { tone: 'empty', mark: '?' },
  helper_restricted: { tone: 'offline', mark: '◐' },
  slow: { tone: 'offline', mark: '⏱' },
  ai_unavailable: { tone: 'offline', mark: 'A' },
}

export default function SearchState({
  variant,
  title,
  text,
  actions,
  children,
  bare,
  headingLevel,
  className,
}: SearchStateProps) {
  const look = LOOK[variant]
  return (
    <div data-part="search-state" data-variant={variant} className="flex w-full flex-col gap-3">
      <StateBox
        tone={look.tone}
        mark={look.mark}
        title={title}
        {...(text !== undefined ? { text } : {})}
        {...(actions !== undefined ? { actions } : {})}
        {...(bare !== undefined ? { bare } : {})}
        {...(headingLevel !== undefined ? { headingLevel } : {})}
        {...(className !== undefined ? { className } : {})}
      />
      {children}
    </div>
  )
}
