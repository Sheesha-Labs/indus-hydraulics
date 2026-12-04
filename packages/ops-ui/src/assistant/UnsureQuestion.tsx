'use client'

import { cn } from '../lib/cn'
import Chip from '../status/Chip'
import { useActionGuard } from '../lib/online-guard'

/**
 * The one Unsure card (S36-T02, board 221): the kind as an eyebrow, an Unsure chip and the question in plain
 * words, what it is unsure about with the evidence, the two best options as secondary buttons and "Something
 * else". Never a primary button: the pattern never pushes a choice. Nothing is written until a person chooses.
 */
export interface UnsureQuestionProps {
  kindLabel: string
  /** Specimen only: the board reference on the right. */
  boardRef?: string
  question: string
  evidence: string
  options: readonly [{ key: string; label: string }, { key: string; label: string }]
  onChoose?: (key: string) => void
  onSomethingElse?: () => void
  busy?: boolean
  className?: string
}

const OPTION =
  'io-focus border-io-stroke bg-io-card text-io-ink hover:bg-io-row-hover rounded-io-ctl h-io-btn-sm border px-3 text-[13px] disabled:opacity-50'

export default function UnsureQuestion({
  kindLabel,
  boardRef,
  question,
  evidence,
  options,
  onChoose,
  onSomethingElse,
  busy = false,
  className,
}: UnsureQuestionProps) {
  const guard = useActionGuard()
  const off = busy || guard.disabled
  return (
    <section
      data-part="unsure-question"
      className={cn(
        'rounded-io-card border-io-line bg-io-card flex min-w-0 flex-col gap-3 border px-4 py-4',
        className
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="io-eyebrow">{kindLabel}</span>
        {boardRef ? <span className="text-io-ink-3 text-[11px]">{boardRef}</span> : null}
      </span>
      <span className="flex items-center gap-2">
        <Chip tone="warn" label="Unsure" />
        <span className="text-io-ink text-[13.5px] font-medium">{question}</span>
      </span>
      <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">{evidence}</p>
      <span className="flex flex-wrap items-center gap-2">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            disabled={off}
            {...(guard.reason ? { title: guard.reason } : {})}
            onClick={() => onChoose?.(o.key)}
            className={OPTION}
          >
            {o.label}
          </button>
        ))}
        <button
          type="button"
          disabled={off}
          onClick={onSomethingElse}
          className="io-focus text-io-ink-3 hover:text-io-ink rounded-io-tag px-2.5 text-[12.5px]"
        >
          Something else
        </button>
      </span>
    </section>
  )
}
