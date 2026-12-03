'use client'

import { useState } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { ConfirmDialog } from '@indus/ops-ui/overlay'
import { rollbackIntakeAction } from '../../../app/(console)/settings/intake/actions/cutover'

/**
 * Board 237 · Roll back intake… (S21-T01, ADR-26): the destructive secondary. The reason is required; the route
 * goes back to the old admin through the database function and the step turns Rolled back. Radix AlertDialog:
 * focus starts on Cancel, Escape cancels, focus returns to the button.
 */
export default function RollbackIntakeDialog({ disabled }: { disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setReason('')
      }}
      trigger={
        <Button variant="danger" disabled={disabled}>
          Roll back intake…
        </Button>
      }
      title="Roll back website intake?"
      consequences={[
        'Website forms and call-backs go to the old admin again.',
        'Submissions already queued for Operations stay queued and are replayed when you switch back.',
      ]}
      text={
        <label className="mt-1 flex flex-col gap-1 text-[12.5px]">
          <span>Reason (recorded with the change)</span>
          <textarea
            required
            rows={2}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-2 py-1.5"
          />
        </label>
      }
      confirmLabel="Roll back intake"
      busyLabel="Rolling back…"
      onConfirm={() =>
        reason.trim().length < 5
          ? Promise.resolve({
              success: false as const,
              error: 'Give the reason (5 characters or more).',
            })
          : rollbackIntakeAction({ reason })
      }
    />
  )
}
