'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import {
  createChangeUploadUrlAction,
  submitChangeRequestAction,
} from '../../app/(client)/q/[token]/changes/actions'
import { ClientTextarea, Honeypot } from './ClientField'
import FileDrop, { type UploadedFile } from './FileDrop'

/**
 * Board 229 · Ask for changes: the lines (optional), a message and up to six files, then Send to Indus. It reaches
 * Indus as a reply in the client's thread and a "Client reply" card; the confirmation names who will answer.
 */
export default function ChangesForm({
  token,
  lines,
  maxMb,
  who,
}: {
  token: string
  lines: { no: number; label: string }[]
  maxMb: number
  who: string
}) {
  const mountedAt = useRef(0)
  useEffect(() => {
    if (!mountedAt.current) mountedAt.current = performance.now()
  }, [])
  const [chosen, setChosen] = useState<number[]>([])
  const [message, setMessage] = useState('')
  const [files, setFiles] = useState<UploadedFile[]>([])
  const [website, setWebsite] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()

  if (done)
    return (
      <p role="status" data-part="changes-done" className="text-io-ink m-0 text-[15px]">
        {who} has your message and will reply by email.
      </p>
    )

  return (
    <form
      data-part="changes-form"
      className="flex max-w-[520px] flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        start(async () => {
          const r = await submitChangeRequestAction({
            token,
            lines: chosen,
            message,
            files,
            website,
            fillMs: Math.round(performance.now() - mountedAt.current),
          })
          if (!r.success) setError(r.error)
          else setDone(true)
        })
      }}
    >
      <Honeypot value={website} onChange={setWebsite} />
      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="io-eyebrow mb-3">Lines (optional)</legend>
        {lines.map((l) => (
          <label key={l.no} className="flex items-start gap-2.5 text-[14px]">
            <input
              type="checkbox"
              checked={chosen.includes(l.no)}
              onChange={(e) =>
                setChosen(e.target.checked ? [...chosen, l.no] : chosen.filter((n) => n !== l.no))
              }
              className="io-focus mt-0.5 size-[18px] flex-none"
            />
            <span>
              Line {l.no} · {l.label}
            </span>
          </label>
        ))}
      </fieldset>
      <ClientTextarea label="Message" value={message} onChange={setMessage} rows={5} />
      <FileDrop
        token={token}
        slot={createChangeUploadUrlAction}
        label="Drop files or browse"
        hint={`Up to six PDF, JPEG or PNG files, ${maxMb} MB each`}
        max={6}
        maxMb={maxMb}
        value={files}
        onChange={setFiles}
      />
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[13.5px]">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" variant="navy" size="client" busy={pending}>
          Send to Indus
        </Button>
      </div>
    </form>
  )
}
