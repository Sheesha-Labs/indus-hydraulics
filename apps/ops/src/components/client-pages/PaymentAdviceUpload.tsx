'use client'

import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import {
  createAdviceUploadUrlAction,
  uploadPaymentAdviceAction,
} from '../../app/(client)/d/[token]/actions'
import FileDrop, { type UploadedFile } from './FileDrop'

/**
 * Board 230 · Upload payment advice (proforma only). The advice reaches Indus as an unverified document with a task
 * to check it against Zoho; it never records a payment.
 */
export default function PaymentAdviceUpload({ token, maxMb }: { token: string; maxMb: number }) {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<UploadedFile[]>([])
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (done)
    return (
      <p role="status" className="text-io-ink m-0 text-[14px]">
        Thank you. Indus will confirm once the payment shows in the account.
      </p>
    )
  if (!open)
    return (
      <Button variant="secondary" size="client" className="w-full" onClick={() => setOpen(true)}>
        Upload payment advice
      </Button>
    )
  return (
    <div className="flex flex-col gap-3">
      <FileDrop
        token={token}
        slot={createAdviceUploadUrlAction}
        label="Drop the payment advice here, or browse"
        hint={`PDF, JPEG or PNG, up to ${maxMb} MB`}
        maxMb={maxMb}
        value={files}
        onChange={setFiles}
      />
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[13px]">
          {error}
        </p>
      ) : null}
      <Button
        variant="secondary"
        size="client"
        disabled={!files.length}
        busy={pending}
        onClick={() =>
          start(async () => {
            const r = await uploadPaymentAdviceAction({ token, file: files[0]! })
            if (r.success) setDone(true)
            else setError(r.error)
          })
        }
      >
        Send payment advice
      </Button>
    </div>
  )
}
