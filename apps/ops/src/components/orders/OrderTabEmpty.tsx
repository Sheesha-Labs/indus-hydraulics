import { EmptyState } from '@indus/ops-ui/states'

/**
 * An order tab before its work arrives (S22-T06): a real empty state that names what will appear there. S24–S26
 * replace each with the tab's board.
 */
const COPY = {
  confirmation: {
    title: 'Nothing to confirm yet',
    text: 'The order acknowledgement and the proforma are drafted when the order is reviewed.',
  },
  advance: {
    title: 'No advance requested yet',
    text: 'The advance request, the client’s payment and its match to the bank appear here once the proforma is sent.',
  },
  suppliers: {
    title: 'No supplier POs yet',
    text: 'Supplier POs are drafted from the selected quotes and held until the advance is received.',
  },
  inspection: {
    title: 'No inspection booked',
    text: 'Inspection bookings and reports appear here when the order needs a third-party inspection.',
  },
  freight: {
    title: 'No freight yet',
    text: 'Freight quotes and the booking appear here when the goods are ready.',
  },
  documents: {
    title: 'No shipping documents yet',
    text: 'The documents the client asked for are tracked here, with what is still missing.',
  },
  delivery: {
    title: 'Not delivered yet',
    text: 'Delivery, the client’s receipt and any claim appear here once the goods ship.',
  },
  invoices: {
    title: 'No invoices yet',
    text: 'Tax invoices and payments against this order appear here after delivery.',
  },
  profit: {
    title: 'No costs recorded yet',
    text: 'Revenue, costs and the margin as earned appear here as costs are recorded.',
  },
} as const

export type OrderTabKey = keyof typeof COPY

export default function OrderTabEmpty({ tab }: { tab: OrderTabKey }) {
  return (
    <div data-built={`order-${tab}`} className="min-w-0">
      <EmptyState mark="SO" title={COPY[tab].title} text={COPY[tab].text} headingLevel={2} />
    </div>
  )
}
