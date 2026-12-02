'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@indus/ops-ui/controls'
import {
  sendTestSubmissionAction,
  testStatusAction,
} from '../../../app/(console)/settings/intake/actions/intake'

/**
 * "Send a test submission" (board 235): one flagged row through the website's outbox, then watch for Operations
 * to consume it: "Test received at hh:mm", or after two minutes "Test not received after 2 minutes".
 */
const TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export default function TestSubmissionButton() {
  const [state, setState] = useState<
    | { kind: 'idle' }
    | { kind: 'waiting'; since: string }
    | { kind: 'ok'; at: string }
    | { kind: 'late' }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' })
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (state.kind !== 'waiting') return
    const started = Date.now()
    timer.current = setInterval(() => {
      void testStatusAction({ since: state.since }).then((r) => {
        if (r.success && r.data.received) setState({ kind: 'ok', at: r.data.received })
        else if (Date.now() - started > 120_000) setState({ kind: 'late' })
      })
    }, 3_000)
    return () => {
      if (timer.current) clearInterval(timer.current)
    }
  }, [state])

  return (
    <div className="flex items-center gap-3">
      <p role="status" className="text-io-ink-2 m-0 text-[12.5px]">
        {state.kind === 'waiting'
          ? 'Test sent · waiting for Operations…'
          : state.kind === 'ok'
            ? `Test received at ${TIME.format(new Date(state.at))}`
            : state.kind === 'late'
              ? 'Test not received after 2 minutes'
              : state.kind === 'error'
                ? state.message
                : ''}
      </p>
      <Button
        variant="secondary"
        disabled={state.kind === 'waiting'}
        onClick={() => {
          void sendTestSubmissionAction({}).then((r) =>
            r.success
              ? setState({ kind: 'waiting', since: r.data.sentAt })
              : setState({ kind: 'error', message: r.error })
          )
        }}
      >
        Send a test submission
      </Button>
    </div>
  )
}
