/**
 * Long-job progress (S36-T04, board 223). Pure. The ETA is a smoothed rate over the last samples (none until
 * three), written as "about 1 h 40 min left"; a job writes its progress at most once per 5 % or 10 s, and always
 * on finish, so a 9,000-email backfill does not hammer the database.
 */
export interface JobSample {
  done: number
  /** Milliseconds since epoch. */
  at: number
}

/** Seconds left at the smoothed rate, or null until there are three samples or no rate. */
export function etaSeconds(
  samples: readonly JobSample[],
  total: number | null,
  alpha = 0.4
): number | null {
  if (total === null || samples.length < 3) return null
  let rate: number | null = null
  for (let i = 1; i < samples.length; i++) {
    const dt = (samples[i]!.at - samples[i - 1]!.at) / 1000
    const dd = samples[i]!.done - samples[i - 1]!.done
    if (dt <= 0 || dd < 0) continue
    const r = dd / dt
    rate = rate === null ? r : alpha * r + (1 - alpha) * rate
  }
  const left = total - samples.at(-1)!.done
  if (!rate || rate <= 0) return null
  return Math.max(0, Math.round(left / rate))
}

export function formatEta(seconds: number | null): string | null {
  if (seconds === null) return null
  if (seconds < 60) return 'less than a minute left'
  const m = Math.round(seconds / 60)
  if (m < 60) return `about ${m} min left`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return `about ${h} h${rest ? ` ${rest} min` : ''} left`
}

export interface LastWrite {
  done: number
  at: number
}

/** Write now? On a 5 % step of the total, after 10 s, or when the job finishes. */
export function shouldWrite(
  last: LastWrite | null,
  next: { done: number; at: number; total: number | null; finished?: boolean }
): boolean {
  if (next.finished || !last) return true
  if (next.at - last.at >= 10_000) return true
  return next.total !== null && next.total > 0 && (next.done - last.done) / next.total >= 0.05
}
