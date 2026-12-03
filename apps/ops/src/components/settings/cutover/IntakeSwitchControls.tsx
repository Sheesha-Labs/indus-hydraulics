'use client'

import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Check } from '@indus/ops-ui/status'
import {
  switchIntakeToOpsAction,
  verifyIntakeTestAction,
} from '../../../app/(console)/settings/intake/actions/cutover'

/**
 * Cutover step 4 (S21-T04, board 237): Switch intake to Operations (refused with the list of what is missing), then
 * the live test: the website's own contact form sent with the subject TEST INTAKE (Operations writes nothing into
 * the website's tables), checked here: one enquiry, one acknowledgement, the alert linked, the sweep empty.
 */
type TestCheck = { key: string; label: string; ok: boolean }

export default function IntakeSwitchControls({
  route,
  since,
  primary,
}: {
  route: 'admin' | 'both' | 'ops'
  /** When the step started (the switch); the test is looked for after it. */
  since: string | null
  primary: boolean
}) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const [checks, setChecks] = useState<TestCheck[] | null>(null)
  const switched = route === 'ops'
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {switched ? null : (
          <Button
            size="sm"
            variant={primary ? 'primary' : 'secondary'}
            disabled={pending}
            onClick={() =>
              start(async () => {
                setMessage(null)
                const r = await switchIntakeToOpsAction({})
                setMessage(
                  r.success
                    ? `Switched. ${r.data.replayed ? `${r.data.replayed} queued submissions replayed. ` : ''}Now send the test.`
                    : r.error
                )
              })
            }
          >
            Switch intake to Operations
          </Button>
        )}
        {switched ? (
          <Button
            size="sm"
            variant={primary ? 'primary' : 'secondary'}
            disabled={pending}
            onClick={() =>
              start(async () => {
                setMessage(null)
                const r = await verifyIntakeTestAction({
                  since: since ?? new Date(Date.now() - 30 * 60_000).toISOString(),
                })
                if (!r.success) return setMessage(r.error)
                if (r.data.state === 'waiting') {
                  setChecks(null)
                  return setMessage(
                    'No TEST INTAKE submission yet. It can take two minutes to arrive.'
                  )
                }
                setChecks(r.data.checks)
                setMessage(
                  r.data.passed
                    ? 'The test round-tripped. Step 4 is done.'
                    : 'The test arrived, but not every check passed.'
                )
              })
            }
          >
            Check the test submission
          </Button>
        ) : null}
      </div>
      {switched ? (
        <p className="text-io-ink-2 m-0 text-[12.5px]">
          Submit the contact form on indushydraulics.com with the subject “TEST INTAKE”, then check
          it here.
        </p>
      ) : null}
      {checks ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px]">
          {checks.map((c) => (
            <li key={c.key} className="flex items-center gap-2">
              <Check mark={c.ok ? 'ok' : 'bad'} label={c.ok ? 'Passed' : 'Failed'} />
              {c.label}
            </li>
          ))}
        </ul>
      ) : null}
      {message ? (
        <p role="status" className="text-io-ink-2 m-0 text-[12.5px]">
          {message}
        </p>
      ) : null}
    </div>
  )
}
