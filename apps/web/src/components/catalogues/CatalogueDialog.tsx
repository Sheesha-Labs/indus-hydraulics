'use client'

import { requestCatalogue } from '../../actions/catalogue'
import { trackEvent } from '../../lib/analytics'
import LeadDialog from '../leads/LeadDialog'

type Props = { slug: string; title: string; edition: string; onClose: () => void }

/** The catalogues hub's download form: `LeadDialog` with the catalogue's copy and action. */
export default function CatalogueDialog({ slug, title, edition, onClose }: Props) {
  return (
    <LeadDialog
      eyebrow="Catalogue download"
      title={title}
      subtitle={`Edition ${edition} · PDF`}
      mode="open"
      openingLabel="Opening catalogue…"
      submitLabel="Open catalogue"
      fields={{ slug }}
      submit={requestCatalogue}
      copy={{
        announceOpened: 'Catalogue opened in a new tab.',
        announceRecorded: 'Request received.',
        openedTitle: 'Your catalogue is open in a new tab.',
        openedLinkText: 'open the catalogue',
        recordedTitle: 'Thanks — request received.',
        recordedBody: (email) => <>Our export desk will email the catalogue to {email}.</>,
        privacy: 'We use these details only to follow up on your enquiry.',
      }}
      onSuccess={() => trackEvent('catalogue_submit_success', { slug })}
      onClose={onClose}
    />
  )
}
