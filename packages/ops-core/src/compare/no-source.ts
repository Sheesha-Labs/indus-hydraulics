/**
 * A line with no source (S16-T05, board 169): nobody quoted it, every supplier asked either regretted or stayed
 * silent after the last chaser, and supplier research for its group finished without a candidate. Research still
 * running, or never run, is not "no source": Compare says "Find suppliers" first.
 */
export interface NoSourceInput {
  quotes: number
  asked: readonly { status: string; chasersSent: number }[]
  /** null when no research has run for the line's group. */
  research: { finished: boolean; candidates: number } | null
  maxChasers: number
}

export type NoSourceVerdict =
  | { noSource: true }
  | {
      noSource: false
      why: 'quoted' | 'not_asked' | 'waiting' | 'research_pending' | 'research_found'
    }

export function detectNoSource(i: NoSourceInput): NoSourceVerdict {
  if (i.quotes > 0) return { noSource: false, why: 'quoted' }
  if (!i.asked.length) return { noSource: false, why: 'not_asked' }
  const done = i.asked.every(
    (a) =>
      a.status === 'regretted' ||
      a.status === 'withdrawn' ||
      ((a.status === 'no_reply' ||
        a.status === 'sent' ||
        a.status === 'opened' ||
        a.status === 'auto_reply') &&
        a.chasersSent >= i.maxChasers)
  )
  if (!done) return { noSource: false, why: 'waiting' }
  if (!i.research || !i.research.finished) return { noSource: false, why: 'research_pending' }
  if (i.research.candidates > 0) return { noSource: false, why: 'research_found' }
  return { noSource: true }
}
