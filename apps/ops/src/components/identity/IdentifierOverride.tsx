'use client'

import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'
import { overrideIdentifierCheckAction } from '../../actions/identity/override-identifier-check'

/**
 * "Override with a reason" (S12-T01b, ADR-13): the Owner lets a model-only identifier finding through, with a reason
 * of at least ten characters recorded on the run and in the activity trail. A word-for-word hit never offers this.
 */
export default function IdentifierOverride({ runId }: { runId: string }) {
  const id = useId()
  const router = useRouter()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [pending, start] = useTransition()
  if (!open)
    return (
      <span>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          Override with a reason
        </Button>
      </span>
    )
  const ok = reason.trim().length >= 10
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ok) return
        start(async () => {
          const r = await overrideIdentifierCheckAction({ runId, reason: reason.trim() })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else {
            toast({ kind: 'success', title: 'Overridden: this email may be approved' })
            router.refresh()
          }
        })
      }}
    >
      <label htmlFor={`${id}-reason`} className="text-io-ink-2 text-[12.5px]">
        Why is this safe to send? (recorded with your name)
      </label>
      <textarea
        id={`${id}-reason`}
        rows={3}
        maxLength={500}
        className="io-focus-field border-io-stroke bg-io-card rounded-io-ctl border px-3 py-2 text-[13px]"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <span className="flex gap-2">
        <Button size="sm" type="submit" variant="secondary" disabled={!ok || pending}>
          Override
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </span>
    </form>
  )
}
