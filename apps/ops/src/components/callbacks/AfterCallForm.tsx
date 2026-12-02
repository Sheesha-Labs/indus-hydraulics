'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { logCallAction } from '../../app/(console)/callbacks/actions/callbacks'

/**
 * Board 234 "After the call": the outcome, a typed note (no recording: the Assistant takes no audio) and what the
 * call becomes. A note on a call that reached them asks the Assistant for the follow-up email (Review).
 */
const OUTCOMES = [
  ['spoke', 'Spoke'],
  ['no_answer', 'No answer'],
  ['wrong_number', 'Wrong number'],
  ['spam', 'Spam'],
] as const
const CONVERT = [
  ['none', 'Nothing yet'],
  ['lead', 'Lead'],
  ['enquiry', 'Enquiry'],
] as const

export default function AfterCallForm({ id }: { id: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number][0]>('spoke')
  const [convert, setConvert] = useState<(typeof CONVERT)[number][0]>('none')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <form
      aria-label="After the call"
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        start(async () => {
          const r = await logCallAction({
            id,
            outcome,
            note,
            convert: outcome === 'spoke' ? convert : 'none',
          })
          if (!r.success) return setError(r.error)
          toast({
            kind: 'success',
            title: r.data.became ? `Call logged · became ${r.data.became}` : 'Call logged',
          })
          router.refresh()
        })
      }}
    >
      <fieldset className="m-0 flex flex-wrap gap-x-4 gap-y-2 border-0 p-0">
        <legend className="io-eyebrow mb-1.5">Outcome</legend>
        {OUTCOMES.map(([v, label]) => (
          <label key={v} className="flex items-center gap-1.5 text-[13px]">
            <input
              type="radio"
              name="outcome"
              value={v}
              checked={outcome === v}
              onChange={() => setOutcome(v)}
              className="io-focus accent-io-accent"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1.5">
        <span className="io-eyebrow">Call note</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={4000}
          rows={4}
          placeholder="What they need, where, by when, and what you promised"
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field placeholder:text-io-ink-4 border px-3 py-2 text-[13px] leading-[1.5]"
        />
      </label>
      {outcome === 'spoke' ? (
        <fieldset className="m-0 flex flex-wrap gap-x-4 gap-y-2 border-0 p-0">
          <legend className="io-eyebrow mb-1.5">The call becomes</legend>
          {CONVERT.map(([v, label]) => (
            <label key={v} className="flex items-center gap-1.5 text-[13px]">
              <input
                type="radio"
                name="convert"
                value={v}
                checked={convert === v}
                onChange={() => setConvert(v)}
                className="io-focus accent-io-accent"
              />
              {label}
            </label>
          ))}
        </fieldset>
      ) : null}
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[12.5px]">
          {error}
        </p>
      ) : null}
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Log call
        </Button>
      </div>
    </form>
  )
}
