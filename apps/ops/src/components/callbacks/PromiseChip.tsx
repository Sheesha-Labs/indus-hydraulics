'use client'

import { useEffect, useState } from 'react'
import { Chip } from '@indus/ops-ui/status'
import type { PromiseView } from '../../data/callbacks'

/**
 * Board 234's promise column: a countdown from the server's dueAt ("18 min left"), "Overdue 4 min" in the bad
 * tone once it lapses, a fixed opening time for an after-hours request ("Due Mon 10:00"), or the outcome.
 */
export default function PromiseChip({ promise }: { promise: PromiseView }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (promise.kind !== 'countdown') return
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [promise.kind])
  if (promise.kind === 'status') return <Chip tone={promise.tone} label={promise.label} />
  if (promise.kind === 'due') return <Chip tone="n" label={promise.label} />
  const mins = Math.round((new Date(promise.dueAt).getTime() - now) / 60_000)
  return mins >= 0 ? (
    <Chip tone="acc" label={`${mins} min left`} />
  ) : (
    <Chip tone="bad" label={`Overdue ${-mins} min`} />
  )
}
