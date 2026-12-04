'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  closeReissueAction,
  correctionEmailAction,
  reissueAction,
  undoReissueAction,
} from '../../../app/(console)/orders/[ref]/exceptions/actions/reissue'

/** Board 201 · cancel and reissue: the controls (S28-T07). */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
type Reason =
  | 'wrong_price'
  | 'wrong_address'
  | 'wrong_quantity'
  | 'wrong_attachment'
  | 'client_request'
  | 'typo'
  | 'other'
const REASONS: Array<[Reason, string]> = [
  ['wrong_price', 'Wrong price'],
  ['wrong_address', 'Wrong address'],
  ['client_request', 'Client request'],
  ['typo', 'Typo'],
  ['wrong_quantity', 'Wrong quantity'],
  ['wrong_attachment', 'Wrong attachment'],
  ['other', 'Other'],
]
function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, done: string | null = null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done)
      router.refresh()
    })
  return { pending, message, run }
}
const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null

export function ReissueForm({
  orderRef,
  documents,
}: {
  orderRef: string
  documents: Array<{ id: string; label: string; number: string | null; refusal: string | null }>
}) {
  const { pending, message, run } = useRun()
  const usable = documents.filter((d) => !d.refusal)
  const [doc, setDoc] = useState(usable[0]?.id ?? '')
  const [reason, setReason] = useState<Reason>('wrong_address')
  const [note, setNote] = useState('')
  return (
    <div className="flex flex-col gap-3 text-[12.5px]">
      <select
        aria-label="Document"
        value={doc}
        onChange={(e) => setDoc(e.currentTarget.value)}
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]"
      >
        {usable.map((d) => (
          <option key={d.id} value={d.id}>
            {d.number ?? d.label} · {d.label}
          </option>
        ))}
      </select>
      <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0">
        <legend className="sr-only">Reason</legend>
        {REASONS.map(([k, label]) => (
          <label
            key={k}
            data-state={reason === k ? 'on' : 'off'}
            className="border-io-stroke rounded-io-pill data-[state=on]:bg-io-navy data-[state=on]:border-io-navy cursor-pointer border px-3 py-1.5 data-[state=on]:text-white"
          >
            <input
              type="radio"
              name="reissue-reason"
              value={k}
              checked={reason === k}
              onChange={() => setReason(k)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <input
        aria-label="Note"
        placeholder="What changes (optional)"
        value={note}
        onChange={(e) => setNote(e.currentTarget.value)}
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]"
      />
      <span className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || !doc}
          onClick={() =>
            run(
              () => reissueAction({ orderRef, documentId: doc, reason, note: note.trim() || null }),
              'Cancelled and reissued as a draft.'
            )
          }
        >
          Cancel and reissue
        </Button>
        <Msg m={message} />
      </span>
    </div>
  )
}

export function UndoReissue({ orderRef, exceptionId }: { orderRef: string; exceptionId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => run(() => undoReissueAction({ orderRef, exceptionId }), 'Undone.')}
      >
        Undo
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function CorrectionDraft({
  orderRef,
  exceptionId,
  redraft,
}: {
  orderRef: string
  exceptionId: string
  redraft: boolean
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="primary"
        disabled={pending}
        onClick={() =>
          run(() => correctionEmailAction({ orderRef, exceptionId }), 'Drafted in Review.')
        }
      >
        {redraft ? 'Redraft' : 'Draft for review'}
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function CloseReissue({ orderRef, exceptionId }: { orderRef: string; exceptionId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => run(() => closeReissueAction({ orderRef, exceptionId }), 'Closed.')}
      >
        Mark done
      </Button>
      <Msg m={message} />
    </span>
  )
}
