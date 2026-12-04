'use client'

import { countdown } from '@indus/ops-core'
import { useEffect, useState } from 'react'
import { cn } from '../lib/cn'
import Chip from '../status/Chip'

export interface TenderCountdownProps {
  /** ISO instant of the bid closing. */
  closingAt: string
  /** The server's clock when it rendered, so the first paint matches the server's. */
  renderedAt: string
  /** settings `tenders.closing_day_alert_hours` (bad within it). */
  alertHours: number
  className?: string
}

/**
 * The tender header's countdown chip (S32-T01, board 172 "Closes in 5 d 22 h"): ticks every 60 s on the client
 * from the closing time the server gives it. Warn within a week, bad within the closing-day window, "Closed"
 * after. Pure maths in ops-core `countdown`.
 */
export default function TenderCountdown({
  closingAt,
  renderedAt,
  alertHours,
  className,
}: TenderCountdownProps) {
  const [now, setNow] = useState(() => new Date(renderedAt))
  useEffect(() => {
    const tick = () => setNow(new Date())
    const first = setTimeout(tick, 0)
    const t = setInterval(tick, 60_000)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [])
  const c = countdown(new Date(closingAt), now, alertHours)
  return (
    <span data-part="tender-countdown" data-tone={c.tone} aria-live="off">
      <Chip tone={c.tone} label={c.label} className={cn(className)} />
    </span>
  )
}
