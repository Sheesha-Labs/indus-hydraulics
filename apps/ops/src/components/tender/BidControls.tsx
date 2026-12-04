'use client'

import { Button } from '@indus/ops-ui/controls'
import { ConfirmDialog, Modal, useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  buildBidPackAction,
  downloadBidPackAction,
  markBidItemNaAction,
  recordSubmissionAction,
  setTenderOutcomeAction,
} from '../../app/(console)/enquiries/[ref]/tender/actions/bid'
import TenderUploadDrop from './TenderUploadDrop'

const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-field w-full border px-3 text-[13px] tabular-nums'

/** Build, Preview, Download ZIP and the view's primary "Download merged PDF" (incomplete pack: confirm or refusal). */
export function PackButtons({
  enquiryRef,
  pdfFileId,
  canBuild,
  hasBuild,
}: {
  enquiryRef: string
  pdfFileId: string | null
  canBuild: boolean
  hasBuild: boolean
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [confirm, setConfirm] = useState<{ which: 'pdf' | 'zip'; text: string } | null>(null)
  const download = (which: 'pdf' | 'zip', ok: boolean) =>
    start(async () => {
      const r = await downloadBidPackAction({ enquiryRef, which, confirm: ok })
      if (!r.success) toast({ kind: 'error', title: r.error })
      else if (r.data.confirmText) setConfirm({ which, text: r.data.confirmText })
      else if (r.data.url) window.location.assign(r.data.url)
    })
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canBuild ? (
        <Button
          variant="secondary"
          busy={pending}
          onClick={() =>
            start(async () => {
              const r = await buildBidPackAction({ enquiryRef })
              toast(
                r.success
                  ? { kind: 'success', title: 'Building the pack…' }
                  : { kind: 'error', title: r.error }
              )
              if (r.success) router.refresh()
            })
          }
        >
          {hasBuild ? 'Rebuild pack' : 'Build pack'}
        </Button>
      ) : null}
      {pdfFileId ? (
        <a
          href={`/api/files/${pdfFileId}?inline=1`}
          target="_blank"
          rel="noreferrer"
          className="border-io-stroke bg-io-card text-io-ink hover:bg-io-paper rounded-io-ctl io-focus h-io-btn inline-flex items-center border px-3.5 text-[13px]"
        >
          Preview
        </a>
      ) : null}
      <Button
        variant="secondary"
        disabled={!hasBuild || pending}
        onClick={() => download('zip', false)}
      >
        Download ZIP
      </Button>
      <Button
        variant="primary"
        disabled={!hasBuild || pending}
        onClick={() => download('pdf', false)}
      >
        Download merged PDF
      </Button>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => (o ? undefined : setConfirm(null))}
        title="Download an incomplete pack?"
        text={confirm?.text}
        consequences={['The file is downloaded as it is; nothing is submitted.']}
        confirmLabel="Download anyway"
        onConfirm={async () => {
          const c = confirm!
          const r = await downloadBidPackAction({ enquiryRef, which: c.which, confirm: true })
          if (r.success && r.data.url) window.location.assign(r.data.url)
          return r.success
            ? { success: true as const, data: undefined }
            : { success: false as const, error: r.error }
        }}
      />
    </div>
  )
}

/** An item's file (signed upload) or "Not needed" with a reason. */
export function ItemActions({
  enquiryRef,
  itemId,
  label,
}: {
  enquiryRef: string
  itemId: string
  label: string
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [open, setOpen] = useState<'attach' | 'na' | null>(null)
  const [note, setNote] = useState('')
  const [pending, start] = useTransition()
  return (
    <span className="flex items-center gap-2">
      <Button
        variant="link"
        size="xs"
        onClick={() => setOpen('attach')}
        aria-label={`Attach a file: ${label}`}
      >
        Attach
      </Button>
      <Button
        variant="link"
        size="xs"
        onClick={() => setOpen('na')}
        aria-label={`Not needed: ${label}`}
      >
        N/A
      </Button>
      <Modal
        open={open !== null}
        onOpenChange={(o) => (o ? undefined : setOpen(null))}
        title={open === 'na' ? `Not needed: ${label}` : `Attach: ${label}`}
        actions={
          open === 'na' ? (
            <>
              <Button variant="ghost" onClick={() => setOpen(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                busy={pending}
                disabled={note.trim().length < 3}
                onClick={() =>
                  start(async () => {
                    const r = await markBidItemNaAction({ enquiryRef, itemId, note })
                    if (!r.success) toast({ kind: 'error', title: r.error })
                    else {
                      setOpen(null)
                      router.refresh()
                    }
                  })
                }
              >
                Save
              </Button>
            </>
          ) : (
            <Button variant="ghost" onClick={() => setOpen(null)}>
              Close
            </Button>
          )
        }
      >
        {open === 'na' ? (
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Why it is not needed</span>
            <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        ) : (
          <TenderUploadDrop
            enquiryRef={enquiryRef}
            purpose={{ kind: 'bid_item', itemId }}
            title="Drop the file"
            text="PDF, Excel, Word or a photo. Checked for supplier names when the pack is built."
            onDone={() => setOpen(null)}
          />
        )}
      </Modal>
    </span>
  )
}

const METHODS = [
  { value: 'email', title: 'Email', sub: null },
  { value: 'portal', title: 'Portal', sub: 'Posted by hand' },
  { value: 'hand_delivery', title: 'Hand delivery', sub: null },
] as const

/** The submission record (the rail's own action): method, time, receipt ref and receipt file. Owner only. */
export function SubmissionForm({
  enquiryRef,
  version,
  defaultMethod,
  isOwner,
}: {
  enquiryRef: string
  version: number
  defaultMethod: 'email' | 'portal' | 'hand_delivery'
  isOwner: boolean
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [method, setMethod] = useState<(typeof METHODS)[number]['value']>(defaultMethod)
  const [at, setAt] = useState('')
  const [receipt, setReceipt] = useState('')
  const [file, setFile] = useState<{ id: string; name: string } | null>(null)
  const [pending, start] = useTransition()
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="sr-only">Submission method</legend>
        {METHODS.map((m) => (
          <label
            key={m.value}
            className={`rounded-io-ctl flex cursor-pointer items-start gap-2.5 border px-3.5 py-3 ${method === m.value ? 'border-io-accent' : 'border-io-line'}`}
          >
            <input
              type="radio"
              name="submission-method"
              className="io-focus mt-1"
              checked={method === m.value}
              onChange={() => setMethod(m.value)}
            />
            <span className="flex flex-col">
              <span className="text-io-ink text-[13px] font-medium">{m.title}</span>
              {m.sub ? <span className="text-io-ink-3 text-[12px]">{m.sub}</span> : null}
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1.5 text-[12px]">
        <span className="text-io-ink-2 font-medium">Submitted at</span>
        <input
          className={field}
          type="datetime-local"
          value={at}
          onChange={(e) => setAt(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[12px]">
        <span className="text-io-ink-2 font-medium">Receipt reference</span>
        <input className={field} value={receipt} onChange={(e) => setReceipt(e.target.value)} />
      </label>
      {file ? (
        <p className="text-io-ink-2 m-0 text-[12.5px]">{file.name} · uploaded</p>
      ) : (
        <TenderUploadDrop
          enquiryRef={enquiryRef}
          purpose={{ kind: 'receipt' }}
          title="Drop the receipt"
          text="The portal’s confirmation, a PDF or a screenshot."
          onDone={(f) => setFile({ id: f.fileId, name: f.name })}
        />
      )}
      <Button
        variant="navy"
        busy={pending}
        disabled={!isOwner || pending || !at}
        onClick={() =>
          start(async () => {
            const r = await recordSubmissionAction({
              enquiryRef,
              method,
              submittedAt: new Date(at).toISOString(),
              receiptRef: receipt.trim() || null,
              receiptFileId: file?.id ?? null,
              version,
            })
            if (!r.success) toast({ kind: 'error', title: r.error })
            else {
              toast({ kind: 'success', title: 'Submission recorded' })
              router.refresh()
            }
          })
        }
      >
        Record submission
      </Button>
      {!isOwner ? (
        <p className="text-io-ink-3 m-0 text-[12px]">The Owner records the submission.</p>
      ) : null}
    </div>
  )
}

const NEXT: Record<string, Array<{ to: string; label: string }>> = {
  submitted: [
    { to: 'under_evaluation', label: 'Under evaluation' },
    { to: 'clarification_requested', label: 'Clarification requested' },
    { to: 'awarded', label: 'Awarded' },
    { to: 'not_awarded', label: 'Not awarded' },
  ],
  under_evaluation: [
    { to: 'clarification_requested', label: 'Clarification requested' },
    { to: 'awarded', label: 'Awarded' },
    { to: 'not_awarded', label: 'Not awarded' },
  ],
  clarification_requested: [
    { to: 'under_evaluation', label: 'Under evaluation' },
    { to: 'awarded', label: 'Awarded' },
    { to: 'not_awarded', label: 'Not awarded' },
  ],
}

/** After submission: the next states, each a quiet button; award and loss ask for the PO ref or the reason. */
export function OutcomeButtons({
  enquiryRef,
  status,
  version,
}: {
  enquiryRef: string
  status: string
  version: number
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [asking, setAsking] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const go = (to: string) =>
    start(async () => {
      const r = await setTenderOutcomeAction({
        enquiryRef,
        status: to as 'under_evaluation',
        note: null,
        awardPoRef: to === 'awarded' ? value.trim() || null : null,
        lostReason: to === 'not_awarded' ? 'price' : null,
        winningPrice: null,
        winningCurrency: null,
        version,
      })
      if (!r.success) toast({ kind: 'error', title: r.error })
      else {
        setAsking(null)
        router.refresh()
      }
    })
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {(NEXT[status] ?? []).map((n) => (
          <Button
            key={n.to}
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => (n.to === 'awarded' ? setAsking('awarded') : go(n.to))}
          >
            {n.label}
          </Button>
        ))}
      </div>
      {asking === 'awarded' ? (
        <span className="flex items-center gap-2">
          <input
            aria-label="Award PO reference"
            placeholder="Award PO reference (optional)"
            className={field}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button size="sm" variant="secondary" busy={pending} onClick={() => go('awarded')}>
            Save
          </Button>
        </span>
      ) : null}
    </div>
  )
}
