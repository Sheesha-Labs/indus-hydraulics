'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Banner } from '@indus/ops-ui/status'
import { selectScenarioAction } from '../../app/(console)/enquiries/[ref]/compare/actions/picks'
import type { ScenarioCardView } from '../../data/compare'
import { cn } from '@indus/ops-ui/lib/cn'

/**
 * Board 148 scenario cards: four starting picks with their totals. Choosing one re-picks only the lines without a
 * person's override; the selected card carries the accent ring.
 */
export default function ScenarioCards({
  enquiryRef,
  cards,
  canPick,
}: {
  enquiryRef: string
  cards: ScenarioCardView[]
  canPick: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-2">
      <div data-part="scenarios" className="grid grid-cols-4 gap-3">
        {cards.map((c) => (
          <button
            key={c.key}
            type="button"
            disabled={!canPick || pending}
            aria-pressed={c.selected}
            data-state={c.selected ? 'on' : 'off'}
            onClick={() =>
              start(async () => {
                const r = await selectScenarioAction({
                  enquiryRef,
                  scenario: c.key,
                  replaceOverrides: false,
                })
                if (r.success) {
                  setError(null)
                  router.refresh()
                } else setError(r.error)
              })
            }
            className={cn(
              'bg-io-card rounded-io-card io-focus flex min-w-0 flex-col gap-1 border px-3.5 py-3 text-left',
              c.selected
                ? 'border-io-accent ring-io-accent ring-1'
                : 'border-io-line hover:border-io-stroke-hover'
            )}
          >
            <span className="text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase">
              {c.label}
            </span>
            <span className="text-io-ink text-[18px] font-medium">{c.total}</span>
            <span className="text-io-ink-3 text-[12px] leading-[1.45]">{c.sub}</span>
          </button>
        ))}
      </div>
      {error ? (
        <Banner tone="bad" className="px-3 py-2 text-[12.5px]">
          {error}
        </Banner>
      ) : null}
    </div>
  )
}
