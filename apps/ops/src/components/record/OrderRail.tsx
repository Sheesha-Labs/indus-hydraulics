import { EXCEPTION_KINDS } from '@indus/ops-core'
import { Card, type KVPair } from '@indus/ops-ui/card'
import type { OrderCockpit } from '../../data/order-cockpit'

/**
 * The order cockpit's 330 rail (S22-T06): order value, advance, client delivery and margin from the one cockpit
 * read (the margin is already null for a viewer without margins), and what waits in Review for this order. S28: the
 * order's exceptions (boards 195-201), one link each.
 */
export default function OrderRail({ c }: { c: OrderCockpit }) {
  const r = c.rail
  const pairs: KVPair[] = [
    {
      label: 'Order value',
      value: r.orderValue,
      ...(r.orderValueAed ? { sub: r.orderValueAed } : {}),
    },
    {
      label: 'Advance',
      value: r.advance.pct
        ? `${r.advance.pct}${r.advance.amount ? ` · ${r.advance.amount}` : ''}`
        : 'None',
      sub: r.advance.status,
    },
    {
      label: 'Client delivery',
      value: r.delivery.date ?? 'Not set',
      ...(r.delivery.daysLeft !== null
        ? {
            sub:
              r.delivery.daysLeft >= 0
                ? `${r.delivery.daysLeft} days left`
                : `${-r.delivery.daysLeft} days late`,
          }
        : {}),
    },
    ...(r.marginPct ? [{ label: 'Margin', value: r.marginPct, sub: 'Estimate at the order' }] : []),
    { label: 'Lines', value: String(r.lines) },
  ]
  return (
    <div data-part="order-rail" className="flex flex-col gap-3">
      <Card eyebrow="Order" pairs={pairs} kvLabelWidth={110} />
      <Card
        eyebrow="Waiting for you"
        text={
          c.pending === 0
            ? 'Nothing on this order is waiting in Review.'
            : `${c.pending} proposal${c.pending === 1 ? '' : 's'} on this order ${c.pending === 1 ? 'is' : 'are'} in Review.`
        }
        {...(c.pending
          ? {
              link: {
                label: 'Open Review',
                href: `/review?record=${encodeURIComponent(`order:${c.id}`)}`,
              },
            }
          : {})}
      />
      <Card
        eyebrow="Exceptions"
        items={EXCEPTION_KINDS.map((k) => ({
          key: k.slug,
          mark: null,
          title: k.label,
          right: { label: 'Open', href: `/orders/${c.ref}/exceptions/${k.slug}` },
        }))}
      />
    </div>
  )
}
