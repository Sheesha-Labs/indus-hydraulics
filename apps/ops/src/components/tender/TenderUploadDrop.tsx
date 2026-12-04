'use client'

import { Dropzone } from '@indus/ops-ui/form'
import { useRouter } from 'next/navigation'
import {
  confirmTenderUploadAction,
  tenderDocSlotAction,
} from '../../app/(console)/enquiries/[ref]/tender/actions/requirements'

export type UploadPurpose =
  | { kind: 'tender_document' }
  | { kind: 'tender_addendum' }
  | { kind: 'evidence'; requirementId: string }
  | { kind: 'renewal'; complianceDocumentId: string }
  | { kind: 'bid_item'; itemId: string }
  | { kind: 'receipt' }

/**
 * A file for the tender (S32-T02): the browser PUTs it to a signed URL, Ops checks its bytes and records it. A
 * tender document or addendum is then read for requirements; evidence and a renewal notice mark their
 * requirements ready.
 */
export default function TenderUploadDrop({
  enquiryRef,
  purpose,
  title,
  text,
  onDone,
}: {
  enquiryRef: string
  purpose: UploadPurpose
  title: string
  text: string
  onDone?: (file: { name: string; fileId: string }) => void
}) {
  const router = useRouter()
  return (
    <Dropzone
      title={title}
      text={text}
      accept={['.pdf', '.xlsx', '.docx', '.png', '.jpg', '.jpeg']}
      upload={async (file) => {
        const slot = await tenderDocSlotAction({ enquiryRef, name: file.name, size: file.size })
        if (!slot.success) return slot
        const put = await fetch(slot.data.uploadUrl, {
          method: 'PUT',
          body: file,
          headers: { 'content-type': file.type || 'application/octet-stream' },
        })
        if (!put.ok) return { success: false, error: 'The upload did not arrive. Try again.' }
        const done = await confirmTenderUploadAction({
          enquiryRef,
          key: slot.data.key,
          filename: file.name,
          purpose,
        })
        return done.success
          ? {
              success: true,
              data: {
                fileId: purpose.kind === 'receipt' ? done.data.storedFileId : done.data.documentId,
              },
            }
          : done
      }}
      onUploaded={(f) => {
        onDone?.(f)
        router.refresh()
      }}
    />
  )
}
