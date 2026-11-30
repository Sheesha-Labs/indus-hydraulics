'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  answerFromIndusAction,
  relayNowAction,
} from '../../../app/(console)/enquiries/[ref]/questions/actions/supplier-questions'

/**
 * Board 64 footer: "Answer from Indus" opens a short answer for the selected question (the share back then waits in
 * Review), and "Relay to client" asks for the bundled relay card now. The header's "Relay to client" is the page's
 * one primary; these are secondary.
 */
export default function QuestionActions({
  enquiryId,
  enquiryRef,
  questionId,
  canAnswer,
  canRelay,
}: {
  enquiryId: string
  enquiryRef: string
  questionId: string | null
  canAnswer: boolean
  canRelay: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const run = (f: () => Promise<{ success: boolean; error?: string }>, ok: string) =>
    start(async () => {
      const r = await f()
      setMessage(r.success ? ok : (r.error ?? 'Not done'))
      if (r.success) {
        setOpen(false)
        setText('')
        router.refresh()
      }
    })
  return (
    <div className="flex flex-col gap-3" data-part="question-actions">
      {open && questionId ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            run(
              () => answerFromIndusAction({ enquiryId, enquiryRef, questionId, text }),
              'Answer saved; the share to the suppliers waits in Review.'
            )
          }}
        >
          <label className="text-io-ink-3 flex flex-col gap-1 text-[12px]">
            Answer for the suppliers (no client name or reference)
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              className="border-io-line rounded-io-ctl bg-io-card text-io-ink io-focus-field border px-3 py-2 text-[13px]"
            />
          </label>
          <span className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={pending || text.trim().length < 2}
            >
              Save answer
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </span>
        </form>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <p className="text-io-ink-3 m-0 max-w-[260px] text-[12.5px]">
          Client and supplier names are never passed across
        </p>
        <span className="flex gap-2">
          {canAnswer && questionId ? (
            <Button type="button" variant="secondary" onClick={() => setOpen((v) => !v)}>
              Answer from Indus
            </Button>
          ) : null}
          {canRelay ? (
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                run(
                  () => relayNowAction({ enquiryId, enquiryRef }),
                  'The relay card is waiting in Review.'
                )
              }
            >
              Relay to client
            </Button>
          ) : null}
        </span>
      </div>
      {message ? (
        <p role="status" className="text-io-ink-2 m-0 text-[12.5px]">
          {message}
        </p>
      ) : null}
    </div>
  )
}
