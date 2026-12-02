import type { OrderStatusStep } from '@indus/ops-core'
import { cn } from '@indus/ops-ui/lib/cn'

/**
 * Board 230 /s: Confirmed · In production · Inspected · Shipped · Delivered (est.), a bar over each step: navy when
 * done, accent for the step in progress, grey after. The word and the date say the state too (never colour alone).
 */
export default function OrderStatusSteps({ steps }: { steps: readonly OrderStatusStep[] }) {
  return (
    <ol
      aria-label="Order progress"
      className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-5"
    >
      {steps.map((s) => (
        <li
          key={s.label}
          data-state={s.state}
          {...(s.state === 'current' ? { 'aria-current': 'step' as const } : {})}
          className="flex flex-col gap-1.5"
        >
          <span
            aria-hidden="true"
            className={cn(
              'rounded-io-pill block h-1.5',
              s.state === 'done'
                ? 'bg-io-navy'
                : s.state === 'current'
                  ? 'bg-io-accent'
                  : 'bg-io-fill-2'
            )}
          />
          <span className="text-io-ink text-[14px] font-medium">
            {s.label}
            <span className="sr-only">
              {s.state === 'done' ? ' (done)' : s.state === 'current' ? ' (next)' : ''}
            </span>
          </span>
          <span className="text-io-ink-3 text-[13px]">{s.date ?? ' '}</span>
        </li>
      ))}
    </ol>
  )
}
