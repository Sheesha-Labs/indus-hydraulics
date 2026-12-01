'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Field } from '@indus/ops-ui/form'
import { cn } from '@indus/ops-ui/lib/cn'
import { Popover } from '@indus/ops-ui/overlay'
import { Banner, Chip } from '@indus/ops-ui/status'
import { pickCellAction } from '../../app/(console)/enquiries/[ref]/compare/actions/picks'
import type { CellView } from '../../data/compare'

/**
 * One quote cell on board 148: a button that opens the pick popover ("Pick this source" with a reason, the landed
 * breakdown, a better-price ask). Current pick: ok wash and ring; a person's override: accent ring and "Your pick".
 */
const REASONS = ['Client prefers this make', 'Faster', 'Supplier reliability'] as const

export default function CompareCell({
  enquiryRef,
  lineId,
  cell,
  canPick,
  landedHref,
  askHref,
}: {
  enquiryRef: string
  lineId: string
  cell: Extract<CellView, { kind: 'quote' }>
  canPick: boolean
  landedHref: string
  askHref: string | null
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const typed = String(new FormData(e.currentTarget).get('reason') ?? '').trim()
    start(async () => {
      const r = await pickCellAction({
        enquiryRef,
        enquiryLineId: lineId,
        supplierQuoteLineId: cell.quoteLineId,
        reason: typed,
      })
      if (r.success) {
        setOpen(false)
        setError(null)
        router.refresh()
      } else setError(r.fieldErrors?.reason ?? r.error)
    })
  }

  // On the green and blue washes the small lines take ink-2: ink-3 at 11px falls under 4.5:1 there.
  const small = cn('block text-[11px]', cell.state === 'none' ? 'text-io-ink-3' : 'text-io-ink-2')
  const body = (
    <>
      <span className="text-io-ink block text-[15px] font-medium">{cell.main}</span>
      <span className={small}>{cell.sub}</span>
      {cell.lead ? <span className={small}>{cell.lead}</span> : null}
      {cell.chips.length ? (
        <span className="mt-1 flex flex-wrap gap-1">
          {cell.chips.map((c) => (
            <Chip key={c.label} tone={c.tone} label={c.label} />
          ))}
        </span>
      ) : null}
    </>
  )
  const look = cn(
    'block h-full w-full px-2.5 py-[9px] text-left text-[12px] leading-[1.4]',
    cell.state === 'pick' && 'bg-io-ok-tint inset-ring-io-pick-line inset-ring-[1.5px]',
    cell.state === 'override' && 'bg-io-override-wash inset-ring-io-accent inset-ring-[1.5px]',
    cell.blocked && 'text-io-ink-3 line-through'
  )
  if (!canPick || cell.blocked)
    return (
      <div data-cell={cell.state} className={look}>
        {body}
      </div>
    )
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      width={280}
      side="bottom"
      align="start"
      title="Pick this source"
      trigger={
        <button
          type="button"
          data-cell={cell.state}
          className={cn(look, 'io-focus hover:bg-io-row-hover')}
        >
          {body}
          <span className="sr-only">, {cell.label}</span>
        </button>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          {REASONS.map((r) => (
            <Button
              key={r}
              type="button"
              size="xs"
              variant={reason === r ? 'primary' : 'secondary'}
              onClick={() => setReason(r)}
            >
              {r}
            </Button>
          ))}
        </div>
        <Field
          key={reason}
          type="text"
          label="Reason"
          name="reason"
          required
          defaultValue={reason}
          placeholder="Why this source"
        />
        {error ? (
          <Banner tone="bad" className="px-3 py-2 text-[12px]">
            {error}
          </Banner>
        ) : null}
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" variant="primary" disabled={pending}>
            Pick this source
          </Button>
          <Link
            href={landedHref as Route}
            scroll={false}
            className="text-io-accent hover:text-io-accent-hover io-focus text-[12px]"
          >
            Open landed cost
          </Link>
          {askHref ? (
            <Link
              href={askHref as Route}
              scroll={false}
              className="text-io-accent hover:text-io-accent-hover io-focus text-[12px]"
            >
              Ask for better price
            </Link>
          ) : null}
        </div>
      </form>
    </Popover>
  )
}
