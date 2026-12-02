import { Button } from '@indus/ops-ui/controls'
import type { ClientContact } from '../../data/client-pages'
import ContactLine from './ContactLine'

/**
 * The aside of board 228: Accept this quotation (the one primary), Ask for changes, Download PDF, then who to
 * contact. Under 1024 the template turns it into the sticky bottom bar: Accept across, the other two side by side,
 * 44 high. A replaced quotation keeps only Download PDF (no Accept on a superseded revision). Plain links: no
 * prefetch, so nothing fetches a client page that a person did not open.
 */
export default function ClientActions({
  token,
  canAccept,
  contact,
}: {
  token: string
  canAccept: boolean
  contact: ClientContact
}) {
  return (
    <div
      data-part="client-actions"
      className="lg:border-io-line lg:rounded-io-card flex flex-col gap-3 lg:border lg:p-5"
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-1 lg:gap-3">
        {canAccept ? (
          <>
            <Button asChild variant="navy" size="client" className="col-span-2 lg:col-span-1">
              <a href={`/q/${token}/accept`}>Accept this quotation</a>
            </Button>
            <Button asChild variant="secondary" size="client">
              <a href={`/q/${token}/changes`}>Ask for changes</a>
            </Button>
          </>
        ) : null}
        <Button
          asChild
          variant="secondary"
          size="client"
          className={canAccept ? undefined : 'col-span-2 lg:col-span-1'}
        >
          <a href={`/api/client/pdf/${token}`} rel="nofollow">
            Download PDF
          </a>
        </Button>
      </div>
      <div className="border-io-line hidden border-t pt-4 lg:block">
        <ContactLine contact={contact} />
      </div>
    </div>
  )
}
