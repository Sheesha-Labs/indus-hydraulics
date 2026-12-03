import type { DenyTerm } from './scan'

/**
 * The two forwarder identifier modes (S25-T03; ADR-13, §4.7). A forwarder moves the goods, so it may learn where
 * they go, but never whose order they are or what anyone pays:
 *   forwarder_request  the full client deny-list (names, aliases, domains, emails) and the order's references; the
 *                      delivery city, port and country are not identifiers and are never on the list.
 *   forwarder_booking  as the request, except the consignee: the client's name and aliases may appear as consignee
 *                      (`freight.bookingMayNameConsignee`), with the delivery address. The client PO, the quotation
 *                      number, the enquiry ref and client part numbers stay blocked; prices are caught by scanMoney.
 */
export type ForwarderMode = 'forwarder_request' | 'forwarder_booking'

export interface ForwarderDenyInput {
  /** Every client's identity terms (clientDenyList). */
  clientTerms: readonly DenyTerm[]
  /** The order's own references: client PO number, quotation number, enquiry ref, client part numbers. */
  orderRefs: readonly string[]
  /** The consignee's name and aliases (booking only). */
  consignee?: { name: string; aliases: readonly string[] } | null
  mayNameConsignee?: boolean
}

export function forwarderDenyList(mode: ForwarderMode, i: ForwarderDenyInput): DenyTerm[] {
  const allowed =
    mode === 'forwarder_booking' && i.consignee && i.mayNameConsignee !== false
      ? new Set(
          [i.consignee.name, ...i.consignee.aliases]
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
        )
      : new Set<string>()
  const refs = i.orderRefs
    .map((r) => r.trim().toLowerCase())
    .filter((r) => r.length >= 3)
    .map((term) => ({ term, kind: 'client reference' }))
  return [...i.clientTerms.filter((t) => !allowed.has(t.term.trim().toLowerCase())), ...refs]
}
