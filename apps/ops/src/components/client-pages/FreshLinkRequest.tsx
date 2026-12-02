'use client'

import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { requestFreshLinkAction } from '../../app/(client)/fresh-link/actions'

/**
 * Board 231 "Request a fresh link": optionally the visitor's email (so Indus knows who asked), then one request.
 * Nothing is ever sent automatically: the Owner sees it on Today and sends a link himself.
 */
export default function FreshLinkRequest({ token }: { token: string }) {
  const [email, setEmail] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (done)
    return (
      <p role="status" className="text-io-ink m-0 text-[15px]">
        {done}
      </p>
    )
  return (
    <form
      className="flex w-full max-w-[420px] flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const r = await requestFreshLinkAction({ token, email: email.trim() || undefined })
          if (r.success) setDone('Indus will send you a fresh link by email.')
          else setError(r.error)
        })
      }}
    >
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span className="text-io-ink-2">Your email (optional)</span>
        <input
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="io-focus-field border-io-stroke rounded-io-ctl bg-io-card h-io-btn-client border px-3 text-[15px]"
        />
      </label>
      <div>
        <Button type="submit" variant="navy" size="client" busy={pending}>
          Request a fresh link
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[13px]">
          {error}
        </p>
      ) : null}
    </form>
  )
}
