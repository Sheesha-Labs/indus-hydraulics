'use client'

import type { CadenceSteps } from '@indus/ops-core'
import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'
import { saveCadenceAction } from '../../../app/(console)/settings/follow-up/actions/cadence'
import type { CadenceRow } from '../../../server/followup/cadences'

/**
 * One follow-up cadence (Settings › Follow-up cadence): its touches in working days after the anchor, each a
 * reminder to a person (#21) or a drafted email to the client (#22, Draft and ask), and what happens after the last
 * one. The Owner edits and saves; a Helper reads.
 */
const FIELD =
  'io-focus-field border-io-stroke bg-io-card text-io-ink rounded-io-ctl h-io-field min-w-0 border px-3 text-[13px] tabular-nums disabled:bg-io-paper disabled:border-io-line disabled:text-io-ink-2'
const KIND = {
  reminder_to_user: 'Remind a person',
  email_to_client: 'Draft an email to the client',
}

export default function CadenceEditor({ c, canEdit }: { c: CadenceRow; canEdit: boolean }) {
  const id = useId()
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [steps, setSteps] = useState<CadenceSteps>(c.steps)
  const [makeDefault, setMakeDefault] = useState(false)
  const dirty = makeDefault || JSON.stringify(steps) !== JSON.stringify(c.steps)
  const setTouch = (i: number, t: Partial<CadenceSteps['touches'][number]>) =>
    setSteps((s) => ({ ...s, touches: s.touches.map((x, j) => (j === i ? { ...x, ...t } : x)) }))
  const days = (v: string, min: number) => Math.max(min, Math.min(260, Math.round(Number(v) || 0)))

  return (
    <section
      aria-labelledby={`${id}-name`}
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border p-4"
    >
      <header className="flex items-baseline justify-between gap-3">
        <h3 id={`${id}-name`} className="m-0 text-[14px] font-medium">
          {c.name}
          {c.isDefault ? <span className="text-io-ink-3 font-normal"> · default</span> : null}
        </h3>
        <span className="text-io-ink-3 text-[12px]">
          {c.clients
            ? `${c.clients} client${c.clients === 1 ? '' : 's'} chose it`
            : 'Chosen by rule'}
        </span>
      </header>
      <label className="text-io-ink-2 flex items-center gap-2 text-[12.5px]">
        Count from
        <select
          className={FIELD}
          disabled={!canEdit}
          value={steps.anchor}
          onChange={(e) =>
            setSteps((s) => ({ ...s, anchor: e.target.value === 'award' ? 'award' : 'sent' }))
          }
        >
          <option value="sent">the quotation being sent (or the last logged touch)</option>
          <option value="award">the client’s award date</option>
        </select>
      </label>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {steps.touches.map((t, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="text-io-ink-3 w-[48px]">Step {i + 1}</span>
            <input
              aria-label={`Step ${i + 1}: working days after`}
              type="number"
              min={0}
              max={260}
              className={`${FIELD} w-[84px]`}
              disabled={!canEdit}
              value={t.afterWorkingDays}
              onChange={(e) => setTouch(i, { afterWorkingDays: days(e.target.value, 0) })}
            />
            <span className="text-io-ink-2">working days after:</span>
            <select
              aria-label={`Step ${i + 1}: what happens`}
              className={FIELD}
              disabled={!canEdit}
              value={t.kind}
              onChange={(e) =>
                setTouch(i, {
                  kind:
                    e.target.value === 'email_to_client' ? 'email_to_client' : 'reminder_to_user',
                })
              }
            >
              {Object.entries(KIND).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            {canEdit ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setSteps((s) => ({ ...s, touches: s.touches.filter((_, j) => j !== i) }))
                }
              >
                Remove
              </Button>
            ) : null}
          </li>
        ))}
      </ol>
      {canEdit && steps.touches.length < 12 ? (
        <span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setSteps((s) => ({
                ...s,
                touches: [
                  ...s.touches,
                  {
                    afterWorkingDays: (s.touches.at(-1)?.afterWorkingDays ?? 0) + 5,
                    kind: 'reminder_to_user',
                  },
                ],
              }))
            }
          >
            Add a step
          </Button>
        </span>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="io-focus"
            disabled={!canEdit}
            checked={!!steps.after}
            onChange={(e) =>
              setSteps((s) => ({
                ...s,
                after: e.target.checked
                  ? { everyWorkingDays: 10, maxMore: 2, thenTask: true }
                  : null,
              }))
            }
          />
          After the last step, remind every
        </label>
        {steps.after ? (
          <>
            <input
              aria-label="Remind every n working days"
              type="number"
              min={1}
              max={260}
              className={`${FIELD} w-[72px]`}
              disabled={!canEdit}
              value={steps.after.everyWorkingDays}
              onChange={(e) =>
                setSteps((s) => ({
                  ...s,
                  after: s.after && { ...s.after, everyWorkingDays: days(e.target.value, 1) },
                }))
              }
            />
            <span className="text-io-ink-2">working days, up to</span>
            <input
              aria-label="Extra reminders (empty: no limit)"
              type="number"
              min={0}
              max={52}
              className={`${FIELD} w-[64px]`}
              disabled={!canEdit}
              value={steps.after.maxMore ?? ''}
              onChange={(e) =>
                setSteps((s) => ({
                  ...s,
                  after: s.after && {
                    ...s.after,
                    maxMore: e.target.value === '' ? null : Math.min(52, days(e.target.value, 0)),
                  },
                }))
              }
            />
            <span className="text-io-ink-2">more times</span>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="io-focus"
                disabled={!canEdit}
                checked={steps.after.thenTask}
                onChange={(e) =>
                  setSteps((s) => ({
                    ...s,
                    after: s.after && { ...s.after, thenTask: e.target.checked },
                  }))
                }
              />
              then an “Unresponsive” task
            </label>
          </>
        ) : null}
      </div>
      {canEdit ? (
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="secondary"
            disabled={!dirty || pending}
            onClick={() =>
              start(async () => {
                const r = await saveCadenceAction({ id: c.id, steps, makeDefault })
                if (!r.success) toast({ kind: 'error', title: r.error })
                else {
                  toast({ kind: 'success', title: `${c.name} saved` })
                  setMakeDefault(false)
                  router.refresh()
                }
              })
            }
          >
            Save
          </Button>
          {!c.isDefault ? (
            <label className="text-io-ink-2 flex items-center gap-2 text-[12.5px]">
              <input
                type="checkbox"
                className="io-focus"
                checked={makeDefault}
                onChange={(e) => setMakeDefault(e.target.checked)}
              />
              Make this the default
            </label>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
