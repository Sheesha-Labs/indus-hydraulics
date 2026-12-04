import { cn } from '../lib/cn'
import Chip from './Chip'

/**
 * Board 220's inline badge (S36-T01): what a system state is doing to this one item — "In queue", "Sends on
 * resume", "Queued 08:30", "Not checked since 07:30". A status chip with a small clock mark; data only.
 */
export interface HeldBadgeProps {
  label: string
  tone: 'warn' | 'n' | 'info' | 'bad'
  className?: string
}

export default function HeldBadge({ label, tone, className }: HeldBadgeProps) {
  return (
    <span data-part="held-badge" className={cn('inline-flex', className)}>
      <Chip tone={tone === 'info' ? 'acc' : tone} label={label} className="h-io-tag" />
    </span>
  )
}
