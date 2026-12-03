'use client'

import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Modal } from '@indus/ops-ui/overlay'
import { undoImportAction } from '../../app/(console)/history-import/actions/summary'

/**
 * Board 121 · Undo import… (S20-T06, ADR-11): the Owner only, with the consequence in words and a typed "UNDO".
 * ops.import.undo removes what nobody touched; Gmail and Zoho are never changed.
 */
export default function UndoImportDialog({
  jobId,
  removable,
  kept,
}: {
  jobId: string
  removable: number
  kept: number
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Undo import…
      </Button>
      {message ? (
        <p role="status" className="text-io-ink-2 m-0 mt-2 text-[12.5px]">
          {message}
        </p>
      ) : null}
      <Modal
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title="Undo this import?"
        consequences={[
          `Removes ${removable.toLocaleString('en-US')} records this import created that nobody has changed.`,
          `${kept.toLocaleString('en-US')} records you have edited or used stay.`,
          'Gmail and Zoho are not touched.',
        ]}
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={pending || text.trim() !== 'UNDO'}
              onClick={() =>
                start(async () => {
                  const r = await undoImportAction({ jobId, confirm: text })
                  setMessage(
                    r.success ? 'Undoing… the counts fall as records are removed.' : r.error
                  )
                  setOpen(false)
                })
              }
            >
              Undo import
            </Button>
          </>
        }
      >
        <label className="mt-3 flex flex-col gap-1 text-[12.5px]">
          <span>Type UNDO to confirm</span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-9 border px-2"
          />
        </label>
      </Modal>
    </>
  )
}
