'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { Button, Segmented, Select } from '@indus/ops-ui/controls'
import {
  setGlobalMarginAction,
  setQuotationCurrencyAction,
  setRoundingAction,
} from '../../app/(console)/enquiries/[ref]/pricing/actions/pricing'

/**
 * Board 154's toolbar: GLOBAL MARGIN slider with the floor tick (lines without a person's own margin follow it),
 * the value and "floor n%", the currency switch with the snapshot rate, and the rounding choice. The track is SVG
 * (presentation attributes; no inline style) under a native range input, so keyboard and screen readers work as
 * for any slider. A change commits when the drag ends.
 */
const MIN = 0
const MAX = 40
const W = 260

export default function PricingControls({
  enquiryRef,
  version,
  globalPct,
  floorPct,
  hardMinPct,
  currency,
  currencies,
  rounding,
}: {
  enquiryRef: string
  version: number
  globalPct: string
  floorPct: number
  hardMinPct: number
  currency: string
  currencies: { code: string; rate: string | null }[]
  rounding: { value: string; options: { value: string; label: string }[] }
}) {
  const router = useRouter()
  const [value, setValue] = useState(Number(globalPct))
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const x = (v: number) => ((Math.min(MAX, Math.max(MIN, v)) - MIN) / (MAX - MIN)) * W

  const run = (p: Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await p
      setError(r.success ? null : (r.error ?? 'It did not work.'))
      router.refresh()
    })
  const commit = (v: number) =>
    run(setGlobalMarginAction({ enquiryRef, version, pct: String(Math.round(v * 2) / 2) }))
  // Keys step the slider; one save once they stop (each save moves the quotation's version).
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const later = (v: number) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => commit(v), 600)
  }

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2" aria-busy={pending}>
      <div className="flex items-center gap-3">
        <span className="text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase">
          Global margin
        </span>
        <div className="relative h-5 w-[260px]">
          <svg
            width={W}
            height={20}
            viewBox={`0 0 ${W} 20`}
            aria-hidden
            className="absolute inset-0"
          >
            <rect x={0} y={8} width={W} height={4} rx={2} className="fill-io-line" />
            <rect x={0} y={8} width={x(value)} height={4} rx={2} className="fill-io-accent" />
            <line
              x1={x(floorPct)}
              x2={x(floorPct)}
              y1={3}
              y2={17}
              strokeWidth={2}
              className="stroke-io-bad"
            />
            <circle
              cx={x(value)}
              cy={10}
              r={6}
              className="fill-io-card stroke-io-accent"
              strokeWidth={2}
            />
          </svg>
          <input
            type="range"
            min={MIN}
            max={MAX}
            step={0.5}
            value={value}
            aria-label="Global margin"
            aria-valuetext={`${value}%`}
            disabled={pending}
            onChange={(e) => setValue(Number(e.target.value))}
            onPointerUp={(e) => commit(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => {
              if (
                [
                  'ArrowLeft',
                  'ArrowRight',
                  'ArrowUp',
                  'ArrowDown',
                  'Home',
                  'End',
                  'PageUp',
                  'PageDown',
                ].includes(e.key)
              )
                later(Number((e.target as HTMLInputElement).value))
            }}
            className="io-focus absolute inset-0 h-5 w-full cursor-pointer opacity-0"
          />
        </div>
        <span className="text-io-ink text-[13px] font-medium tabular-nums">{value}%</span>
        <span className="text-io-ink-3 text-[12px]">floor {floorPct}%</span>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending || value === floorPct || floorPct < hardMinPct}
          onClick={() => {
            setValue(floorPct)
            commit(floorPct)
          }}
        >
          Set to {floorPct}%
        </Button>
      </div>
      <Segmented
        size="sm"
        value={currency}
        options={currencies.map((c) => ({
          value: c.code,
          label: c.rate ? `${c.code} · ${Number(c.rate).toFixed(4)}` : c.code,
        }))}
        aria-label="Quotation currency"
        onValueChange={(ccy) =>
          run(setQuotationCurrencyAction({ enquiryRef, version, currency: ccy }))
        }
      />
      <Select
        aria-label="Rounding"
        value={rounding.value}
        options={rounding.options}
        disabled={pending}
        onChange={(e) =>
          run(
            setRoundingAction({
              enquiryRef,
              version,
              choice: e.target.value as 'settings' | 'up5' | 'up10' | 'none',
            })
          )
        }
      />
      {error ? (
        <p role="alert" className="text-io-bad w-full text-[12px]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
