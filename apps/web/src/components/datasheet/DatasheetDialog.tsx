'use client'

import { requestDatasheet } from '../../actions/datasheet'
import { trackEvent } from '../../lib/analytics'
import LeadDialog from '../leads/LeadDialog'

type Props = {
  sku: string
  productTitle: string
  /** `download`: a datasheet is attached and opens on success. `request`: none yet. */
  mode: 'download' | 'request'
  onClose: () => void
}

/**
 * The product page's datasheet form. The dialog itself is shared with the
 * catalogues hub (`LeadDialog`); this supplies the datasheet's copy and action.
 */
export default function DatasheetDialog({ sku, productTitle, mode, onClose }: Props) {
  const download = mode === 'download'
  return (
    <LeadDialog
      eyebrow={download ? 'Product datasheet' : 'Request a datasheet'}
      title={productTitle}
      subtitle={`Part ${sku}`}
      mode={download ? 'open' : 'record'}
      openingLabel="Opening datasheet…"
      submitLabel={download ? 'Open datasheet' : 'Request datasheet'}
      fields={{ sku }}
      submit={requestDatasheet}
      copy={{
        announceOpened: 'Datasheet opened in a new tab.',
        announceRecorded: 'Datasheet requested.',
        openedTitle: 'Your datasheet is open in a new tab.',
        openedLinkText: 'open the datasheet',
        recordedTitle: 'Thanks — request received.',
        recordedBody: (email) => (
          <>
            This part&rsquo;s datasheet isn&rsquo;t online yet. Our export desk will email it to{' '}
            {email}.
          </>
        ),
        privacy: 'We use these details only to follow up on this part.',
      }}
      onSuccess={() => trackEvent('datasheet_submit_success', { sku, mode })}
      onClose={onClose}
    />
  )
}
