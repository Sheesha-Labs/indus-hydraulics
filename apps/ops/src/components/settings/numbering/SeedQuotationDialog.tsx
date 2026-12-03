'use client'

import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Modal } from '@indus/ops-ui/overlay'
import { seedQuotationAction } from '../../../app/(console)/settings/numbering/actions/numbering'

/**
 * Board 214 · Confirm next number (S21-T03, C4): the evidence per source, the proposed next INDUS/Q (one above
 * everything seen), an input pre-filled with it and the number typed again. The server re-reads the evidence and
 * refuses if it moved, if any source reaches the number, or while the old admin can still issue numbers.
 */
export type SeedEvidenceView = {
  perSource: Array<{
    source: string
    formatted: string | null
    at: string | null
    ref: string | null
  }>
  proposed: number
  hash: string
  frozen: boolean
}

const SOURCE: Record<string, string> = {
  gmail_sent: 'Gmail · sent mail',
  zoho: 'Zoho · estimates',
  legacy_admin: 'Website admin',
  issued: 'Operations · issued',
}
const DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Dubai',
})

export default function SeedQuotationDialog({ evidence }: { evidence: SeedEvidenceView }) {
  const [open, setOpen] = useState(false)
  const [next, setNext] = useState(String(evidence.proposed))
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const n = Number(next)
  const below = Number.isInteger(n) && n > 0 && n < evidence.proposed
  return (
    <>
      <Button variant="primary" className="self-start" onClick={() => setOpen(true)}>
        Confirm next number
      </Button>
      {done ? (
        <p role="status" className="text-io-ink-2 m-0 text-[12.5px]">
          INDUS/Q continues at {done}.
        </p>
      ) : null}
      <Modal
        open={open}
        onOpenChange={(o) => {
          setOpen(o)
          if (!o) {
            setTyped('')
            setError(null)
          }
        }}
        title="Confirm the next INDUS/Q"
        width={560}
        consequences={[
          'Operations issues every INDUS/Q from this number on, at approval.',
          'The number cannot be lowered once a quotation has used it.',
        ]}
        note={
          evidence.frozen
            ? undefined
            : 'The website admin is not frozen yet: the seed will be refused.'
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={pending}
              disabled={pending || below || !(n > 0) || typed.trim() === ''}
              onClick={() =>
                start(async () => {
                  setError(null)
                  const r = await seedQuotationAction({
                    next: n,
                    typed,
                    evidenceHash: evidence.hash,
                  })
                  if (r.success) {
                    setDone(r.data.formatted)
                    setOpen(false)
                  } else setError(r.error)
                })
              }
            >
              Confirm INDUS/Q{n > 0 ? n : ''}
            </Button>
          </>
        }
      >
        <table className="mt-2 w-full border-collapse text-[12.5px]">
          <caption className="sr-only">Highest INDUS/Q seen per source</caption>
          <tbody>
            {evidence.perSource.map((s) => (
              <tr key={s.source} className="border-io-line border-b last:border-b-0">
                <th scope="row" className="text-io-ink-2 py-1.5 pr-3 text-left font-normal">
                  {SOURCE[s.source] ?? s.source}
                </th>
                <td className="py-1.5 tabular-nums">{s.formatted ?? 'nothing seen'}</td>
                <td className="text-io-ink-3 py-1.5 text-right tabular-nums">
                  {s.at ? DATE.format(new Date(s.at)) : ''}
                  {s.source === 'gmail_sent' && s.ref ? (
                    <a
                      href={`https://mail.google.com/mail/u/0/#all/${s.ref}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-io-accent io-focus rounded-io-tag ml-2"
                    >
                      Open
                    </a>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-[12.5px]">
            <span>Next number</span>
            <input
              type="number"
              min={evidence.proposed}
              value={next}
              onChange={(e) => setNext(e.currentTarget.value)}
              aria-invalid={below || undefined}
              className="border-io-stroke rounded-io-ctl io-focus-field h-io-field bg-io-card border px-3 tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-[12.5px]">
            <span>Type it again to confirm</span>
            <input
              value={typed}
              onChange={(e) => setTyped(e.currentTarget.value)}
              placeholder={`Q${n > 0 ? n : evidence.proposed}`}
              className="border-io-stroke rounded-io-ctl io-focus-field h-io-field bg-io-card border px-3 tabular-nums"
            />
          </label>
        </div>
        <p
          className={
            below ? 'text-io-bad m-0 mt-2 text-[12.5px]' : 'text-io-ink-3 m-0 mt-2 text-[12.5px]'
          }
        >
          {below
            ? `Below INDUS/Q${evidence.proposed}: that number may already be in use.`
            : `Proposed INDUS/Q${evidence.proposed}, one above everything seen.`}
        </p>
        {error ? (
          <p role="alert" className="text-io-bad m-0 mt-2 text-[12.5px]">
            {error}
          </p>
        ) : null}
      </Modal>
    </>
  )
}
