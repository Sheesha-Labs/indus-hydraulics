'use client'

import { Button } from '@indus/ops-ui/controls'
import { Modal } from '@indus/ops-ui/overlay'
import { useState } from 'react'
import TenderUploadDrop from './TenderUploadDrop'

/**
 * Board 173's only button-styled action: a company document that lapses during the bid validity gets its
 * renewal notice. The notice is stored as its own document; the company document is not touched.
 */
export default function RenewalNoticeButton({
  enquiryRef,
  complianceDocumentId,
  title,
}: {
  enquiryRef: string
  complianceDocumentId: string
  title: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Attach renewal notice
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={`Renewal notice for ${title}`}
        actions={
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
        }
      >
        <TenderUploadDrop
          enquiryRef={enquiryRef}
          purpose={{ kind: 'renewal', complianceDocumentId }}
          title="Drop the renewal notice"
          text="PDF or a photo. The certificate on file stays as it is."
          onDone={() => setOpen(false)}
        />
      </Modal>
    </>
  )
}
