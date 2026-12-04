import type { ReactNode } from 'react'
import { cn } from '../lib/cn'
import Banner from '../status/Banner'

/**
 * Board 222's failure card (S36-T03): what happened (a banner in the failure's tone), what was and was not sent,
 * and the next step as buttons with ONE primary. Nothing is retried on its own; every button is a person's
 * decision. Data and links only; the app wires the actions.
 */
export interface FailureCardAction {
  label: string
  primary?: boolean
  href?: string
  onClick?: () => void
  disabled?: boolean
}

export interface FailureCardProps {
  eyebrow: string
  /** Specimen only: the board reference on the right. */
  boardRef?: string
  tone: 'bad' | 'warn' | 'info'
  text: ReactNode
  /** A sentence under the banner (e.g. "Usually a filter on their side…"). */
  detail?: ReactNode
  /** Rows between the banner and the buttons (e.g. RecipientResults). */
  children?: ReactNode
  actions: readonly FailureCardAction[]
  footnote?: ReactNode
  className?: string
}

const BTN = 'io-focus rounded-io-ctl h-io-btn-sm inline-flex items-center border px-3 text-[13px]'

export default function FailureCard({
  eyebrow,
  boardRef,
  tone,
  text,
  detail,
  children,
  actions,
  footnote,
  className,
}: FailureCardProps) {
  return (
    <section
      data-part="failure-card"
      className={cn(
        'rounded-io-card border-io-line bg-io-card flex min-w-0 flex-col gap-3 border px-4 py-4',
        className
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="io-eyebrow">{eyebrow}</span>
        {boardRef ? (
          <span className="text-io-ink-3 text-[11px] whitespace-nowrap">{boardRef}</span>
        ) : null}
      </span>
      <Banner tone={tone}>{text}</Banner>
      {detail ? <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">{detail}</p> : null}
      {children}
      <span className="flex flex-wrap gap-2">
        {actions.map((a) => {
          const cls = cn(
            BTN,
            a.primary
              ? 'bg-io-accent border-io-accent text-white'
              : 'border-io-stroke bg-io-card text-io-ink'
          )
          return a.href ? (
            <a key={a.label} href={a.href} className={cls}>
              {a.label}
            </a>
          ) : (
            <button
              key={a.label}
              type="button"
              onClick={a.onClick}
              disabled={a.disabled}
              className={cls}
            >
              {a.label}
            </button>
          )
        })}
      </span>
      {footnote ? <p className="text-io-ink-3 m-0 text-[12px] leading-[1.5]">{footnote}</p> : null}
    </section>
  )
}

/** Per-recipient results of a multi-recipient send ("… · Sent", "… · Failed"). */
export function RecipientResults({
  rows,
}: {
  rows: ReadonlyArray<{ names: string; status: 'Sent' | 'Failed' }>
}) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {rows.map((r) => (
        <li
          key={r.names}
          className="rounded-io-ctl border-io-line flex items-center justify-between gap-2 border px-3 py-2.5 text-[13px]"
        >
          <span className="min-w-0 truncate">{r.names}</span>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[11.5px]',
              r.status === 'Sent' ? 'bg-io-ok-tint text-io-ok' : 'bg-io-bad-tint text-io-bad'
            )}
          >
            {r.status}
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Board 222 "Conflict" (S36-T03): someone changed the same proposal while you were editing it. Yours and theirs
 * side by side, removed values struck, added values marked; Keep theirs (primary), Keep mine, Merge both.
 */
export function ConflictCard({
  eyebrow,
  boardRef,
  initials,
  text,
  yours,
  theirs,
  theirName,
  actions,
}: {
  eyebrow: string
  boardRef?: string
  initials: string
  text: string
  yours: ReadonlyArray<{ text: string; removed?: boolean }>
  theirs: ReadonlyArray<{ text: string; added?: boolean }>
  theirName: string
  actions: readonly FailureCardAction[]
}) {
  const col =
    'rounded-io-ctl border-io-line flex min-w-0 flex-col gap-1 border px-2.5 py-2 text-[12.5px]'
  return (
    <FailureCard
      eyebrow={eyebrow}
      {...(boardRef ? { boardRef } : {})}
      tone="info"
      text={
        <span className="flex items-center gap-3">
          <span className="bg-io-card text-io-ink-2 grid size-7 flex-none place-items-center rounded-full text-[10.5px] font-medium">
            {initials}
          </span>
          {text}
        </span>
      }
      actions={actions}
    >
      <div className="grid grid-cols-2 gap-2">
        <div className={col}>
          <b className="font-medium">Yours</b>
          {yours.map((y) => (
            <span
              key={y.text}
              className={y.removed ? 'bg-io-bad-tint text-io-bad px-1 line-through' : ''}
            >
              {y.text}
            </span>
          ))}
        </div>
        <div className={col}>
          <b className="font-medium">{theirName}’s</b>
          {theirs.map((t) => (
            <span key={t.text} className={t.added ? 'bg-io-ok-tint text-io-ok px-1' : ''}>
              {t.text}
            </span>
          ))}
        </div>
      </div>
    </FailureCard>
  )
}
