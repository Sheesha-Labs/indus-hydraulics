import 'server-only'
import type { ImportSourceKey, StageKey } from '@indus/ops-core'
import type { StageHandler, StagePageInput, StagePageResult } from '../types'

/**
 * A stage reads several sources in turn (S20-T02b): "Finding enquiries" reads mail and the old admin, "Reading
 * attachments" reads mail, the old admin's PDFs and dropped folders. A composed stage runs its parts in order, the
 * parts whose source the job reads, keeping one cursor per part; the stage's `done` is the sum of the parts'.
 */
export interface StagePart {
  name: string
  sources: readonly ImportSourceKey[]
  run: (input: StagePageInput) => Promise<StagePageResult>
}

type Cursor = { part: number; inner: Record<string, unknown> | null; base: number }

export function composeStage(key: StageKey, parts: readonly StagePart[]): StageHandler {
  void key
  return async (input) => {
    const on = parts.filter((p) => p.sources.some((s) => input.job.sources.includes(s)))
    const c = (input.cursor as Cursor | null) ?? { part: 0, inner: null, base: 0 }
    const part = on[c.part]
    if (!part)
      return {
        done: c.base,
        total: c.base,
        cursor: c as unknown as Record<string, unknown>,
        finished: true,
      }
    const r = await part.run({
      ...input,
      cursor: c.inner,
      stage: { ...input.stage, done: input.stage.done - c.base },
    })
    const done = c.base + r.done
    if (r.blocked)
      return { ...r, done, cursor: { ...c, inner: r.cursor } as unknown as Record<string, unknown> }
    const next: Cursor =
      r.finished && !r.waitForBatch
        ? { part: c.part + 1, inner: null, base: done }
        : { ...c, inner: r.cursor }
    const last = next.part >= on.length
    return {
      done,
      total: last ? done : null,
      cursor: next as unknown as Record<string, unknown>,
      finished: last && r.finished && !r.waitForBatch,
      ...(r.counters ? { counters: r.counters } : {}),
      ...(r.waitForBatch ? { waitForBatch: r.waitForBatch } : {}),
      ...(r.waitMs ? { waitMs: r.waitMs } : {}),
    }
  }
}
