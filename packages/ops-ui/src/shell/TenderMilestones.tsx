import type { MilestoneCell } from '@indus/ops-core'
import { cn } from '../lib/cn'

export interface TenderMilestonesProps {
  cells: readonly MilestoneCell[]
  className?: string
}

const RULE: Record<MilestoneCell['rule'], string> = {
  accent: 'border-io-accent',
  bad: 'border-io-bad-solid',
  line: 'border-io-line',
}

/**
 * The tender header's six milestones (S32-T01, board 172): Issued · TQ deadline · Site visit · Clarifications
 * close · Bid closing · Bid validity, each under a 3px rule: accent up to the last milestone passed, bad over
 * Bid closing, the line colour elsewhere. Drawn with fixed border classes (never style=).
 */
export default function TenderMilestones({ cells, className }: TenderMilestonesProps) {
  return (
    <dl
      data-part="tender-milestones"
      className={cn('grid grid-cols-6 gap-0', className)}
      aria-label="Tender milestones"
    >
      {cells.map((c) => (
        <div
          key={c.key}
          data-rule={c.rule}
          className={cn(
            'flex min-w-0 flex-col gap-1.5 border-t-[3px] px-3 pt-3 pb-1',
            RULE[c.rule]
          )}
        >
          <dt className="text-io-ink-3 text-[12px]">{c.label}</dt>
          <dd className="text-io-ink text-[12.5px] font-medium">
            {c.value}
            {c.sub ? (
              <span className="text-io-ink-3 block text-[11.5px] font-normal">{c.sub}</span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  )
}
