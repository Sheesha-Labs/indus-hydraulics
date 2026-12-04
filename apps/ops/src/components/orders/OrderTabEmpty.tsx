import ListEmpty from '../states/ListEmpty'

/**
 * An order tab before its work arrives (S22-T06): a real empty state that names what will appear there. The
 * copy is the help_article row `empty.order_<tab>` (S35-T02), with the registry as fallback.
 */
const TABS = [
  'confirmation',
  'advance',
  'suppliers',
  'inspection',
  'freight',
  'documents',
  'delivery',
  'invoices',
  'profit',
] as const

export type OrderTabKey = (typeof TABS)[number]

export default function OrderTabEmpty({ tab, orderRef }: { tab: OrderTabKey; orderRef: string }) {
  return (
    <div data-built={`order-${tab}`} className="min-w-0">
      <ListEmpty k={`order_${tab}`} vars={{ ref: orderRef }} headingLevel={2} />
    </div>
  )
}
