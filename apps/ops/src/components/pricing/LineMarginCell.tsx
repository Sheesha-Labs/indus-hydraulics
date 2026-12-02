'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { cn } from '@indus/ops-ui/lib/cn'
import { setLineMarginAction } from '../../app/(console)/enquiries/[ref]/pricing/actions/pricing'

/**
 * Board 154's margin cell: the suggested value dashed beside the line's own margin, which the Owner edits in place
 * (Enter or leaving the field saves; an empty field returns the line to the suggestion or the slider).
 */
export default function LineMarginCell({
  enquiryRef,
  version,
  enquiryLineId,
  lineNo,
  value,
  suggested,
  belowFloor,
  editable,
}: {
  enquiryRef: string
  version: number
  enquiryLineId: string
  lineNo: number
  value: string | null
  suggested: string | null
  belowFloor: boolean
  editable: boolean
}) {
  const router = useRouter()
  const [draft, setDraft] = useState(value ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const shownSuggestion = suggested && `${value}%` !== suggested ? suggested : null

  const saved = useRef(value ?? '')
  const save = () => {
    if (draft === saved.current) return
    saved.current = draft
    start(async () => {
      const r = await setLineMarginAction({ enquiryRef, version, enquiryLineId, pct: draft.trim() })
      setError(r.success ? null : r.error)
      router.refresh()
    })
  }

  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      {shownSuggestion ? (
        <span
          className="border-io-stroke text-io-ink-3 rounded-io-tag border border-dashed px-1 text-[11.5px] tabular-nums"
          title="Suggested from your history"
        >
          {shownSuggestion}
        </span>
      ) : null}
      {editable ? (
        <input
          inputMode="decimal"
          aria-label={`Margin on line ${lineNo}, percent`}
          aria-invalid={!!error}
          value={draft}
          disabled={pending}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
          }}
          className={cn(
            'io-focus-field rounded-io-tag hover:border-io-stroke w-[52px] border border-transparent bg-transparent px-1 text-right text-[12.5px] tabular-nums',
            belowFloor ? 'text-io-bad font-medium' : 'text-io-ink'
          )}
        />
      ) : (
        <span
          className={cn('tabular-nums', belowFloor ? 'text-io-bad font-medium' : 'text-io-ink')}
        >
          {value ? `${value}%` : '—'}
        </span>
      )}
      {editable ? <span className="text-io-ink-3 text-[12px]">%</span> : null}
      {error ? (
        <span role="alert" className="sr-only">
          {error}
        </span>
      ) : null}
    </span>
  )
}
