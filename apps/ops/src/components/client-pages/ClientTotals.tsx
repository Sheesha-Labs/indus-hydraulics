import type { ClientQuotationView } from '@indus/ops-core'
import { cn } from '@indus/ops-ui/lib/cn'

/** Sub total, VAT and the grand total, as the PDF prints them (board 228). */
export default function ClientTotals({ totals }: { totals: ClientQuotationView['totals'] }) {
  return (
    <dl data-part="client-totals" className="m-0 flex flex-col text-[14px] tabular-nums">
      {totals.map((t) => (
        <div
          key={t.label}
          className={cn(
            'flex items-baseline justify-between gap-6 px-3 py-2.5',
            t.grand && 'bg-io-fill text-[16px] font-semibold'
          )}
        >
          <dt>{t.label}</dt>
          <dd className="m-0 text-right">{t.value}</dd>
        </div>
      ))}
    </dl>
  )
}
