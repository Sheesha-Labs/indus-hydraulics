'use client'

import { PartQuickLookCard, Popover } from '@indus/ops-ui/overlay'
import type { Route } from 'next'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { getPartQuickLook, type PartQuickLook } from '../../actions/read/part-quick-look'

/**
 * Board 164 · a part number that opens its Quick look (S29-T03): a focusable trigger (click, Enter or Space, or a
 * 300 ms hover), the Radix Popover for position, outside click and Escape (focus returns to the number). Fetched on
 * first open through the read action; a stale answer (a newer request in flight) is dropped.
 */
export default function PartNumber({ partId, partNo }: { partId: string; partNo: string }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<'loading' | 'unknown' | 'ready' | 'error'>('loading')
  const [data, setData] = useState<PartQuickLook | null>(null)
  const seq = useRef(0)
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null)
  const load = () => {
    if (data) return
    const mine = ++seq.current
    setState('loading')
    void getPartQuickLook({ partId }).then((r) => {
      if (mine !== seq.current) return
      if (!r.success) return setState('error')
      if ('unknown' in r.data) return setState('unknown')
      setData(r.data)
      setState('ready')
    })
  }
  const change = (next: boolean) => {
    setOpen(next)
    if (next) load()
  }
  return (
    <Popover
      title={partNo}
      open={open}
      onOpenChange={change}
      trigger={
        <button
          type="button"
          aria-haspopup="dialog"
          onMouseEnter={() => {
            hover.current = setTimeout(() => change(true), 300)
          }}
          onMouseLeave={() => {
            if (hover.current) clearTimeout(hover.current)
          }}
          className="text-io-ink io-focus rounded-io-tag tabular-nums underline decoration-dotted underline-offset-2"
        >
          {partNo}
        </button>
      }
    >
      <PartQuickLookCard
        state={state}
        data={data}
        open={
          <Link
            href={`/parts/${data?.partId ?? partId}` as Route}
            className="text-io-accent io-focus"
          >
            Open part →
          </Link>
        }
      />
    </Popover>
  )
}
