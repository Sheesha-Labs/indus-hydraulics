import { ActivityFeed, type ActivityMark } from '@indus/ops-ui/timeline'
import type { Route } from 'next'
import Link from 'next/link'
import type { TimelineEntry } from '../../data/website-submissions'

/**
 * Board 233's right column: "What the Assistant did" with a submission, as a timeline (done grey, the step in
 * progress in accent, what is still to come open), each Assistant step with its Why?; then "Next".
 */
const MARK: Record<TimelineEntry['state'], ActivityMark> = {
  done: 'neutral',
  current: 'assistant',
  todo: 'open',
}

export default function AssistantTimeline({
  entries,
  next,
}: {
  entries: readonly TimelineEntry[]
  next: string | null
}) {
  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="What the Assistant did"
        className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
      >
        <p className="flex items-center justify-between gap-2">
          <span className="io-eyebrow">What the Assistant did</span>
          <span className="bg-io-ink text-io-card rounded-io-tag px-1.5 py-0.5 text-[10.5px] font-semibold tracking-[0.06em] uppercase">
            Assistant
          </span>
        </p>
        {entries.length ? (
          <ActivityFeed
            aria-label="Steps"
            items={entries.map((e, i) => ({
              key: `${i}`,
              time: e.time,
              mark: MARK[e.state],
              text: (
                <span className="flex flex-col gap-0.5">
                  <span className="text-io-ink leading-[1.45]">
                    {e.title}
                    {e.whyRef ? (
                      <>
                        {' '}
                        <Link
                          href={`/why/${e.whyRef}` as Route}
                          className="text-io-accent io-focus rounded-io-tag text-[11.5px] whitespace-nowrap"
                        >
                          Why?
                        </Link>
                      </>
                    ) : null}
                  </span>
                  {e.sub ? (
                    <span className="text-io-ink-3 text-[11.5px] leading-[1.45]">{e.sub}</span>
                  ) : null}
                </span>
              ),
            }))}
          />
        ) : (
          <p className="text-io-ink-3 text-[12.5px]">Nothing yet.</p>
        )}
      </section>
      {next ? (
        <section
          aria-label="Next"
          className="bg-io-card border-io-line rounded-io-card flex flex-col gap-2 border p-5"
        >
          <h2 className="io-eyebrow m-0">Next</h2>
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">{next}</p>
        </section>
      ) : null}
    </div>
  )
}
