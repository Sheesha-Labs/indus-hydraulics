'use client'

import { useState, useTransition, type ReactNode } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { formatDate, formatTime } from '@indus/ops-ui/format'
import { Chip } from '@indus/ops-ui/status'
import type { CutoverStepView } from '../../../data/cutover'
import {
  setCutoverStepStatusAction,
  signOffCutoverStepAction,
} from '../../../app/(console)/settings/intake/actions/cutover'

/**
 * One cutover step (board 237): number, label, status chip, date; open it for the evidence, who marked it, the
 * sign-off and the rollback note. Actions run forward only; Mark done asks for evidence; an Owner-only step
 * marked done by the Helper waits for the Owner, who signs it here. `extra` carries step 4's intake buttons.
 */
const STATUS: Record<
  CutoverStepView['status'],
  { tone: 'ok' | 'acc' | 'n' | 'bad'; label: string }
> = {
  done: { tone: 'ok', label: 'Done' },
  in_progress: { tone: 'acc', label: 'In progress' },
  todo: { tone: 'n', label: 'To do' },
  skipped: { tone: 'n', label: 'Skipped' },
  rolled_back: { tone: 'bad', label: 'Rolled back' },
}

function when(iso: string | null, withTime: boolean): string {
  if (!iso) return '—'
  return withTime ? `${formatDate(iso)} ${formatTime(iso)}` : formatDate(iso)
}

export default function StepRow({
  step,
  isOwner,
  primary,
  extra,
}: {
  step: CutoverStepView
  isOwner: boolean
  /** The current step's main action is the page's one primary. */
  primary: boolean
  extra?: ReactNode
}) {
  const [note, setNote] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const chip =
    step.status === 'done' && step.key === 'coverage'
      ? { tone: 'ok' as const, label: 'Live' }
      : step.signoff === 'awaiting'
        ? { tone: 'acc' as const, label: 'Awaiting sign-off' }
        : STATUS[step.status]
  const run = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      setError(null)
      const r = await fn()
      if (!r.success) setError(r.error ?? 'That didn’t go through. Try again.')
      else setAsking(false)
    })
  const date =
    step.status === 'rolled_back'
      ? (step.rolledBack?.at ?? null)
      : step.status === 'done'
        ? step.doneAt
        : step.startedAt
  return (
    <li className="border-io-line border-b last:border-b-0" data-step={step.key}>
      <details className="group">
        <summary className="io-focus hover:bg-io-paper grid cursor-pointer list-none grid-cols-[36px_1fr_150px_120px] items-center gap-3 px-4 py-3 text-[13px]">
          <span className="text-io-ink-3 tabular-nums">{step.position}</span>
          <span>{step.label}</span>
          <span>
            <Chip tone={chip.tone} label={chip.label} />
          </span>
          <span className="text-io-ink-2 tabular-nums">
            {when(date, step.key === 'intake_switch')}
          </span>
        </summary>
        <div className="bg-io-paper flex flex-col gap-3 px-4 pt-1 pb-4 pl-[64px] text-[12.5px]">
          {step.evidence?.note || step.evidence?.links?.length ? (
            <div className="flex flex-col gap-1">
              <span className="io-eyebrow">Evidence</span>
              {step.evidence.note ? <p className="m-0">{step.evidence.note}</p> : null}
              {step.evidence.links?.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  className="text-io-accent io-focus rounded-io-tag underline underline-offset-2"
                >
                  {l.label}
                </a>
              ))}
            </div>
          ) : null}
          {step.doneBy ? (
            <p className="text-io-ink-2 m-0">
              Marked done by {step.doneBy}, {when(step.doneAt, true)}
            </p>
          ) : null}
          {step.ownerOnly ? (
            <p className="text-io-ink-2 m-0">
              {step.signedOffBy
                ? `Signed off by ${step.signedOffBy}, ${when(step.signedOffAt, true)}`
                : step.signoff === 'awaiting'
                  ? 'Awaiting the Owner’s sign-off'
                  : 'The Owner signs this step off'}
            </p>
          ) : null}
          {step.rolledBack ? (
            <p className="text-io-bad m-0">Rolled back: {step.rolledBack.reason}</p>
          ) : null}
          {step.rollbackNote ? (
            <div className="flex flex-col gap-1">
              <span className="io-eyebrow">Rollback</span>
              <p className="m-0">{step.rollbackNote}</p>
              {step.rollbackSql ? (
                <pre className="border-io-line rounded-io-ctl bg-io-card m-0 overflow-x-auto border p-2.5 text-[11.5px] whitespace-pre-wrap">
                  {step.rollbackSql}
                </pre>
              ) : null}
            </div>
          ) : null}
          {asking ? (
            <label className="flex max-w-[520px] flex-col gap-1">
              <span>What shows this step is done?</span>
              <textarea
                rows={2}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-2 py-1.5"
              />
            </label>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {step.status === 'todo' || step.status === 'rolled_back' ? (
              <Button
                size="sm"
                variant={primary && !asking ? 'primary' : 'secondary'}
                disabled={pending}
                onClick={() =>
                  run(() =>
                    setCutoverStepStatusAction({ key: step.key as never, status: 'in_progress' })
                  )
                }
              >
                Mark in progress
              </Button>
            ) : null}
            {step.status === 'todo' || step.status === 'in_progress' ? (
              asking ? (
                <Button
                  size="sm"
                  variant={primary ? 'primary' : 'secondary'}
                  disabled={pending}
                  onClick={() =>
                    run(() =>
                      setCutoverStepStatusAction({
                        key: step.key as never,
                        status: 'done',
                        evidence: { note },
                      })
                    )
                  }
                >
                  Save and mark done
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant={primary && step.status === 'in_progress' ? 'primary' : 'secondary'}
                  disabled={pending}
                  onClick={() => setAsking(true)}
                >
                  Mark done…
                </Button>
              )
            ) : null}
            {isOwner && step.signoff === 'awaiting' ? (
              <Button
                size="sm"
                variant={primary ? 'primary' : 'secondary'}
                disabled={pending}
                onClick={() => run(() => signOffCutoverStepAction({ key: step.key as never }))}
              >
                Sign off
              </Button>
            ) : null}
            {extra}
          </div>
          {error ? (
            <p role="alert" className="text-io-bad m-0">
              {error}
            </p>
          ) : null}
        </div>
      </details>
    </li>
  )
}
