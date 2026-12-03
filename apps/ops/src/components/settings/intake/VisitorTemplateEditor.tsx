'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { updateVisitorTemplateAction } from '../../../app/(console)/settings/intake/visitor-emails/actions/visitor-emails'
import type { VisitorTemplateView } from '../../../data/intake-settings'

/**
 * Board 236's editor (Owner): subject and body with the template's merge fields as chips (a chip inserts its
 * placeholder at the cursor). Phones, addresses and the company name are merge fields, never typed in.
 */
export default function VisitorTemplateEditor({ t }: { t: VisitorTemplateView }) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [subject, setSubject] = useState(t.subject)
  const [body, setBody] = useState(t.body)
  const [error, setError] = useState<string | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)

  const insert = (field: string) => {
    const el = area.current
    const at = el?.selectionStart ?? body.length
    setBody(`${body.slice(0, at)}{${field}}${body.slice(el?.selectionEnd ?? at)}`)
  }

  return (
    <form
      aria-label="Edit the email"
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        start(async () => {
          const r = await updateVisitorTemplateAction({
            key: t.key,
            subject,
            body,
            expectedVersion: t.version,
          })
          if (!r.success) return setError(r.error)
          toast({ kind: 'success', title: 'Saved · awaiting sign-off' })
          router.refresh()
        })
      }}
    >
      <p className="io-eyebrow m-0">Edit</p>
      <label className="flex flex-col gap-1.5 text-[12.5px]">
        <span className="text-io-ink-2">Subject</span>
        <input
          value={subject}
          maxLength={200}
          onChange={(e) => setSubject(e.target.value)}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-btn border px-3 text-[13px]"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[12.5px]">
        <span className="text-io-ink-2">Email</span>
        <textarea
          ref={area}
          value={body}
          rows={9}
          maxLength={4000}
          onChange={(e) => setBody(e.target.value)}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[13px] leading-[1.5]"
        />
      </label>
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Merge fields">
        <span className="text-io-ink-3 text-[12px]">Insert</span>
        {t.variables.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => insert(v)}
            className="border-io-stroke rounded-io-pill bg-io-card io-focus text-io-ink-2 h-6 border px-2 text-[11.5px]"
          >
            {`{${v}}`}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[12.5px]">
          {error}
        </p>
      ) : null}
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Save
        </Button>
      </div>
    </form>
  )
}
