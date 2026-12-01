'use client'

import { Button } from '@indus/ops-ui/controls'
import { Dropzone } from '@indus/ops-ui/form'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  confirmManualUploadAction,
  createManualSlotAction,
  pasteManualPricesAction,
} from '../../app/(console)/enquiries/[ref]/compare/actions/quotes'

/**
 * Board 147 · manual path (S15-T06): a quote handed over or sent on WhatsApp, dropped for one supplier's RFQ (PDF,
 * Excel or a photo, ≤ 20 MB, checked by its bytes) or pasted as text. The capture opens the same 142 view, the
 * source shown and the values marked.
 */
export default function ManualDrop({
  enquiryRef,
  recipients,
}: {
  enquiryRef: string
  recipients: ReadonlyArray<{ id: string; label: string }>
}) {
  const router = useRouter()
  const [recipientId, setRecipientId] = useState(recipients[0]?.id ?? '')
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!recipients.length) return null
  return (
    <section
      aria-label="Drop a quote"
      className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-io-ink m-0 text-[14px] font-medium">Drop a quote</h2>
        <label className="flex items-center gap-2 text-[12.5px]">
          <span className="text-io-ink-3">For</span>
          <select
            value={recipientId}
            onChange={(e) => setRecipientId(e.target.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2"
          >
            {recipients.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Dropzone
        title="Drop a PDF, Excel or photo, or paste prices"
        text="For quotes handed over or sent on WhatsApp. Opens the same capture view, the source shown and values highlighted."
        accept={['.pdf', '.xlsx', '.xls', '.csv', '.png', '.jpg', '.jpeg', '.webp']}
        upload={async (file) => {
          const slot = await createManualSlotAction({
            recipientId,
            name: file.name,
            size: file.size,
            enquiryRef,
          })
          if (!slot.success) return slot
          const put = await fetch(slot.data.uploadUrl, {
            method: 'PUT',
            body: file,
            headers: { 'content-type': file.type || 'application/octet-stream' },
          })
          if (!put.ok) return { success: false, error: 'The upload did not arrive. Try again.' }
          const done = await confirmManualUploadAction({
            recipientId,
            key: slot.data.key,
            filename: file.name,
            enquiryRef,
          })
          return done.success ? { success: true, data: { fileId: done.data.storedFileId } } : done
        }}
        onUploaded={() => {
          setMsg('Reading the quote… it appears in the list when captured.')
          router.refresh()
        }}
      />
      <details>
        <summary className="io-focus text-io-ink-2 cursor-pointer text-[12.5px]">
          Paste prices instead
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            aria-label="Prices as the supplier gave them"
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-2.5 py-2 text-[13px]"
          />
          <div>
            <Button
              size="sm"
              disabled={pending || text.trim().length < 5}
              onClick={() =>
                start(async () => {
                  const r = await pasteManualPricesAction({ recipientId, text, enquiryRef })
                  setMsg(r.success ? 'Reading the pasted prices…' : r.error)
                  if (r.success) {
                    setText('')
                    router.refresh()
                  }
                })
              }
            >
              Capture pasted prices
            </Button>
          </div>
        </div>
      </details>
      {msg ? <p className="text-io-ink-3 m-0 text-[12px]">{msg}</p> : null}
    </section>
  )
}
