import { STAGE_WEIGHTS, type StageKey } from './stage-plan'

/**
 * Import progress (S20-T02a, board 117, C33). The percent is weighted across the job's stages; the finish time
 * comes from measured throughput over the last ten minutes, never a constant ("about 3 h"). For the first ten
 * minutes, or with nothing measured, there is no estimate and the board says "Working out the time…".
 */
export interface StageProgress {
  key: StageKey
  status: 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'skipped'
  done: number
  total: number | null
}

export function stageFraction(s: StageProgress): number {
  if (s.status === 'done' || s.status === 'skipped') return 1
  if (s.status === 'queued' || !s.total) return 0
  return Math.max(0, Math.min(1, s.done / s.total))
}

/** Whole percent, 0–100; 100 only when every stage is done or skipped. */
export function overallPercent(stages: readonly StageProgress[]): number {
  if (!stages.length) return 0
  let weight = 0
  let got = 0
  for (const s of stages) {
    const w = STAGE_WEIGHTS[s.key]
    weight += w
    got += w * stageFraction(s)
  }
  const pct = (got / weight) * 100
  const complete = stages.every((s) => s.status === 'done' || s.status === 'skipped')
  return complete ? 100 : Math.min(99, Math.floor(pct))
}

/** One sample: the overall percent at a moment (stored on the job's counters after each page). */
export interface ProgressSample {
  at: number
  pct: number
}

export const ETA_WINDOW_MS = 10 * 60_000

/**
 * The expected finish, from the percent gained over the last ten minutes. Null for the first ten minutes of a
 * run, with fewer than two samples in the window, or when nothing moved.
 */
export function estimateFinish(
  samples: readonly ProgressSample[],
  now: number,
  startedAt: number
): number | null {
  if (now - startedAt < ETA_WINDOW_MS) return null
  const recent = samples.filter((s) => now - s.at <= ETA_WINDOW_MS).sort((a, b) => a.at - b.at)
  if (recent.length < 2) return null
  const first = recent[0]!
  const last = recent.at(-1)!
  const gained = last.pct - first.pct
  const elapsed = last.at - first.at
  if (gained <= 0 || elapsed <= 0) return null
  const remaining = 100 - last.pct
  return now + (remaining / gained) * elapsed
}

/** Keep at most the last hour of samples, one a minute. */
export function addSample(
  samples: readonly ProgressSample[],
  next: ProgressSample
): ProgressSample[] {
  const kept = samples.filter((s) => next.at - s.at <= 60 * 60_000)
  const last = kept.at(-1)
  if (last && next.at - last.at < 60_000) kept[kept.length - 1] = next
  else kept.push(next)
  return kept.slice(-60)
}
