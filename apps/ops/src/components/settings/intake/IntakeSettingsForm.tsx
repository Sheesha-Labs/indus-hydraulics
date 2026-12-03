'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button, Select, Toggle } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { saveIntakeSettingsAction } from '../../../app/(console)/settings/intake/actions/intake'
import type { IntakeSettingsPage } from '../../../data/intake-settings'

/** Board 235's values, edited by the Owner: saved with each row's version; an edit is awaiting sign-off again. */
export default function IntakeSettingsForm({ page }: { page: IntakeSettingsPage }) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [v, setV] = useState({
    spamFilter: page.spam.filter,
    duplicateWindowDays: page.intake.duplicateWindowDays,
    maxUploadMb: page.intake.maxUploadMb,
    callbackAlertMinutes: page.intake.callbackAlertMinutes,
    alertEmail: page.alerts.email,
    promiseWording: page.callback.promiseWording,
  })
  const num = (
    k: 'duplicateWindowDays' | 'maxUploadMb' | 'callbackAlertMinutes',
    label: string,
    unit: string
  ) => (
    <label className="flex flex-col gap-1.5 text-[12.5px]">
      <span className="text-io-ink-2">{label}</span>
      <span className="flex items-center gap-2">
        <input
          type="number"
          min={1}
          value={v[k]}
          onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-btn w-20 border px-2.5 text-[13px] tabular-nums"
        />
        <span className="text-io-ink-3">{unit}</span>
      </span>
    </label>
  )
  return (
    <form
      aria-label="Edit intake settings"
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-4 border p-5"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        start(async () => {
          const r = await saveIntakeSettingsAction({
            ...v,
            versions: {
              intake: page.intake.version,
              spam: page.spam.version,
              alerts: page.alerts.version,
              callback: page.callback.version,
            },
          })
          if (!r.success) return setError(r.error)
          toast({
            kind: 'success',
            title: r.data.changed.length ? 'Saved · awaiting sign-off' : 'Nothing changed',
          })
          router.refresh()
        })
      }}
    >
      <p className="io-eyebrow m-0">Edit</p>
      <div className="grid grid-cols-3 gap-4">
        <label className="flex flex-col gap-1.5 text-[12.5px]">
          <span className="text-io-ink-2">Spam filter</span>
          <Select
            aria-label="Spam filter"
            size="md"
            value={v.spamFilter}
            onChange={(e) => setV({ ...v, spamFilter: e.target.value as typeof v.spamFilter })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'standard', label: 'Standard' },
              { value: 'strict', label: 'Strict' },
            ]}
          />
        </label>
        {num('duplicateWindowDays', 'Duplicates within', 'days')}
        {num('maxUploadMb', 'Attachment limit', 'MB')}
        {num('callbackAlertMinutes', 'Call-back alert at', 'minutes')}
        <div className="flex flex-col gap-1.5 text-[12.5px]">
          <span className="text-io-ink-2">Internal alert by email</span>
          <Toggle
            checked={v.alertEmail}
            label="Email the Owner too"
            onCheckedChange={(x) => setV({ ...v, alertEmail: x })}
          />
        </div>
      </div>
      <label className="flex flex-col gap-1.5 text-[12.5px]">
        <span className="text-io-ink-2">Call-back promise wording</span>
        <input
          value={v.promiseWording}
          maxLength={200}
          onChange={(e) => setV({ ...v, promiseWording: e.target.value })}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-btn border px-3 text-[13px]"
        />
        <span className="text-io-ink-3">
          The website popup still shows its own text until the website reads this setting (a later
          website change).
        </span>
      </label>
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[12.5px]">
          {error}
        </p>
      ) : null}
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Save
        </Button>
      </div>
    </form>
  )
}
