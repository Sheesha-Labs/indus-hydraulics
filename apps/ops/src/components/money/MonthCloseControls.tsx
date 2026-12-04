'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  closeMonthAction,
  sendMonthPackAction,
} from '../../app/(console)/money/close/[month]/actions/close'

/** Board 206 · "Send month pack to accountant" (confirmed first; the system channel sends at once) and "Close". */
export default function MonthCloseControls({
  period,
  packSent,
  gaps,
  accountantSet,
}: {
  period: string
  packSent: boolean
  gaps: number
  accountantSet: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => Promise<{ success: boolean; error?: string }>, ok: string) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      setMessage(r.success ? ok : (r.error ?? 'That did not work.'))
      setConfirm(false)
      if (r.success) router.refresh()
    })
  if (packSent)
    return (
      <span className="flex items-center gap-2">
        {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
        <Button
          variant="primary"
          disabled={pending}
          onClick={() => run(() => closeMonthAction({ period }), 'Closed')}
        >
          Close the month
        </Button>
      </span>
    )
  return (
    <span className="flex flex-wrap items-center gap-2">
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
      {confirm ? (
        <>
          <span className="text-[12.5px]">
            {gaps
              ? `${gaps} check${gaps === 1 ? ' is' : 's are'} still open; they are listed in the email. `
              : ''}
            It goes now.
          </span>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirm(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={pending}
            onClick={() => run(() => sendMonthPackAction({ period }), 'Month pack sent')}
          >
            Send now
          </Button>
        </>
      ) : (
        <Button
          variant="primary"
          disabled={pending || !accountantSet}
          title={
            accountantSet ? undefined : 'Add the accountant’s address in Settings › Accounting'
          }
          onClick={() => setConfirm(true)}
        >
          Send month pack to accountant
        </Button>
      )}
    </span>
  )
}
