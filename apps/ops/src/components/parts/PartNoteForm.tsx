'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { addPartNoteAction } from '../../app/(console)/parts/[partId]/actions/part'

/** Board 163 · "Add note", the page's one primary (S29-T02). */
export default function PartNoteForm({ partId }: { partId: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-2">
      <textarea
        aria-label="Note on this part"
        rows={2}
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        placeholder="What to remember about this part"
        className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-2 py-1.5 text-[12.5px]"
      />
      <span className="flex items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          disabled={pending || text.trim().length < 2}
          onClick={() =>
            start(async () => {
              setMessage(null)
              const r = await addPartNoteAction({ partId, text })
              if (!r.success) return setMessage(r.error)
              setText('')
              router.refresh()
            })
          }
        >
          Add note
        </Button>
        {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
      </span>
    </div>
  )
}
