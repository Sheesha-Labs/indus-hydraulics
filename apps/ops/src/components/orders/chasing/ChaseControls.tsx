'use client'

import { Button, Checkbox } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  chaseNowAction,
  recordReadyDateAction,
  statusReplyAction,
} from '../../../app/(console)/orders/[ref]/suppliers/actions/chasing'

/**
 * Board 41 · for the selected PO: what the supplier wrote (the sentence, or the date), a reply with no new date, and
 * Send chase (#29, in Review). The sentence is read in code; a date that could be read two ways is refused.
 */
export default function ChaseControls({ orderRef, poId }: { orderRef: string; poId: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [text, setText] = useState('')
  const [date, setDate] = useState('')
  const [ready, setReady] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const run = (
    p: Promise<{ success: boolean; error?: string; data?: unknown }>,
    done: (d: unknown) => string
  ) =>
    start(async () => {
      setMessage(null)
      const r = await p
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done(r.data))
      setText('')
      router.refresh()
    })
  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex flex-col gap-1 text-[12.5px]">
        What the supplier wrote
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          placeholder="e.g. castings delayed, now ready 25 Nov"
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[12.5px]"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          aria-label="Or pick the new ready date"
          value={date}
          onChange={(e) => setDate(e.currentTarget.value)}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12px] tabular-nums"
        />
        <Checkbox
          checked={ready}
          onChange={(e) => setReady(e.currentTarget.checked)}
          label="Goods are ready"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || (!text.trim() && !date)}
          onClick={() =>
            run(
              recordReadyDateAction({
                orderRef,
                poId,
                date: date || null,
                text: text.trim() || null,
                ready,
              }),
              (d) => {
                const o = d as { date: string; slip: number; asked: boolean }
                return `Ready ${o.date}${o.slip ? ` (${o.slip > 0 ? '+' : ''}${o.slip} d)` : ''}${o.asked ? ' · a decision is on Krishan’s Today' : ''}`
              }
            )
          }
        >
          Record ready date
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending || text.trim().length < 3}
          onClick={() => run(statusReplyAction({ orderRef, poId, text }), () => 'Reply recorded.')}
        >
          Reply, no new date
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            run(chaseNowAction({ orderRef, poId }), () => 'The chase is drafted in Review.')
          }
        >
          Send chase
        </Button>
      </div>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}
