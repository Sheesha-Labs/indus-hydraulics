'use client'

import {
  CHANNEL_LABELS,
  DELIVERY_CHANNELS,
  normaliseChannels,
  type DeliveryChannelName,
} from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { Button, Checkbox, Segmented, Select, Toggle } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { saveNotificationPreferencesAction } from '../../app/(console)/settings/notifications/actions/notifications'
import type { PreferencesPage } from '../../server/notify/preferences'
import HeaderActions from '../route/HeaderActions'
import PushDevices from './PushDevices'

const TIMES = Array.from({ length: 48 }, (_, i) => {
  const t = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`
  return { value: t, label: t }
})

type Draft = Omit<PreferencesPage, 'devices' | 'pushAvailable'>

const draftOf = (p: PreferencesPage): Draft => {
  const { devices: _d, pushAvailable: _p, ...rest } = p
  return rest
}

/**
 * Board 181 · Settings › Notifications: per event, the channels it reaches you on (In-app · Phone push · Email ·
 * Brief only · Off); the three safety alerts are navy, ticked and "always on". Quiet hours, weekends, travel mode,
 * the morning brief and evening summary, then this person's phones. Save sits in the header while anything is
 * changed (T7).
 */
export default function PreferencesForm({ page }: { page: PreferencesPage }) {
  const router = useRouter()
  const initial = useMemo(() => draftOf(page), [page])
  const [draft, setDraft] = useState<Draft>(initial)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false)
    setDraft((d) => ({ ...d, [key]: value }))
  }

  const toggle = (event: string, channel: DeliveryChannelName, on: boolean) => {
    setSaved(false)
    setDraft((d) => ({
      ...d,
      rows: d.rows.map((r) => {
        if (r.event !== event || r.locked) return r
        const next =
          channel === 'off'
            ? on
              ? ['off' as const]
              : r.channels.filter((c) => c !== 'off')
            : on
              ? [...r.channels.filter((c) => c !== 'off'), channel]
              : r.channels.filter((c) => c !== channel)
        return { ...r, channels: normaliseChannels(event, next) }
      }),
    }))
  }

  const save = () =>
    start(async () => {
      const r = await saveNotificationPreferencesAction({
        events: draft.rows.map((r) => ({ event: r.event, channels: r.channels })),
        quietHoursStart: draft.quietHoursStart,
        quietHoursEnd: draft.quietHoursEnd,
        weekendMode: draft.weekendMode,
        travelModeUntil: draft.travelModeUntil,
        briefEnabled: draft.briefEnabled,
        briefTime: draft.briefTime,
        eveningSummary: draft.eveningSummary,
      })
      if (r.success) {
        setError(null)
        setSaved(true)
        router.refresh()
      } else setError(r.error)
    })

  return (
    <div data-built="notification-settings" className="flex flex-col gap-4">
      <HeaderActions>
        {saved && !dirty ? <span className="text-io-ink-3 text-[12.5px]">Saved</span> : null}
        {dirty ? (
          <>
            <Button variant="ghost" onClick={() => setDraft(initial)} disabled={pending}>
              Discard
            </Button>
            <Button variant="primary" onClick={save} disabled={pending}>
              Save
            </Button>
          </>
        ) : null}
      </HeaderActions>
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[13px]">
          {error}
        </p>
      ) : null}

      <Card title="What reaches you" titleAs="h2">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-io-line border-b">
              <th
                scope="col"
                className="text-io-ink-3 py-2 pr-3 text-left text-[11px] font-medium tracking-[0.06em] uppercase"
              >
                Event
              </th>
              {DELIVERY_CHANNELS.map((c) => (
                <th
                  key={c}
                  scope="col"
                  className="text-io-ink-3 w-[92px] py-2 text-center text-[11px] font-medium tracking-[0.06em] uppercase"
                >
                  {CHANNEL_LABELS[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {draft.rows.map((r) => (
              <tr key={r.event} className="border-io-line border-b last:border-b-0">
                <th scope="row" className="text-io-ink py-2.5 pr-3 text-left font-normal">
                  {r.label}
                  {r.locked ? <span className="text-io-ink-3"> · always on</span> : null}
                </th>
                {DELIVERY_CHANNELS.map((c) => {
                  const name = `${r.label}: ${CHANNEL_LABELS[c]}`
                  return (
                    <td key={c} className="py-2.5 text-center">
                      <span className="inline-flex justify-center">
                        {r.locked ? (
                          c === 'off' ? (
                            <Checkbox aria-label={name} checked={false} disabled />
                          ) : (
                            <Checkbox
                              aria-label={name}
                              checked
                              locked={{ reason: 'This safety alert is always on' }}
                            />
                          )
                        ) : (
                          <Checkbox
                            aria-label={name}
                            checked={r.channels.includes(c)}
                            onChange={(e) => toggle(r.event, c, e.currentTarget.checked)}
                          />
                        )}
                      </span>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-io-ink-3 m-0 mt-2 text-[12px]">
          Anything on a channel also shows in the bell and in the morning brief.
        </p>
      </Card>

      <Card title="When" titleAs="h2">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3 text-[13px]">
            <span className="text-io-ink w-[160px]">Quiet hours</span>
            <Select
              aria-label="Quiet hours start"
              size="md"
              options={TIMES}
              value={draft.quietHoursStart}
              onChange={(e) => set('quietHoursStart', e.currentTarget.value)}
            />
            <span className="text-io-ink-3">to</span>
            <Select
              aria-label="Quiet hours end"
              size="md"
              options={TIMES}
              value={draft.quietHoursEnd}
              onChange={(e) => set('quietHoursEnd', e.currentTarget.value)}
            />
            <span className="text-io-ink-3 text-[12px]">Dubai time · only safety alerts push</span>
          </div>
          <div className="flex items-center gap-3 text-[13px]">
            <span className="text-io-ink w-[160px]">Weekends</span>
            <Segmented
              aria-label="Weekends"
              value={draft.weekendMode}
              options={[
                { value: 'same_as_weekdays', label: 'Same as weekdays' },
                { value: 'urgent_only', label: 'Urgent only' },
                { value: 'off', label: 'Off' },
              ]}
              onValueChange={(v) => set('weekendMode', v)}
            />
          </div>
          <div className="flex items-center gap-3 text-[13px]">
            <span className="text-io-ink w-[160px]">Travel mode</span>
            <Toggle
              aria-label="Travel mode"
              checked={draft.travelModeUntil !== null}
              onCheckedChange={(on) =>
                set(
                  'travelModeUntil',
                  on ? new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) : null
                )
              }
            />
            {draft.travelModeUntil ? (
              <label className="text-io-ink-3 flex items-center gap-2">
                Only urgent until
                <input
                  type="date"
                  value={draft.travelModeUntil}
                  onChange={(e) => set('travelModeUntil', e.currentTarget.value || null)}
                  className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field text-io-ink h-9 border px-2 text-[13px]"
                />
              </label>
            ) : null}
          </div>
          <div className="flex items-center gap-3 text-[13px]">
            <span className="text-io-ink w-[160px]">Morning brief</span>
            <Toggle
              aria-label="Morning brief"
              checked={draft.briefEnabled}
              onCheckedChange={(on) => set('briefEnabled', on)}
            />
            <Select
              aria-label="Morning brief time"
              size="md"
              options={TIMES}
              value={draft.briefTime}
              disabled={!draft.briefEnabled}
              onChange={(e) => set('briefTime', e.currentTarget.value)}
            />
            <span className="text-io-ink-3 text-[12px]">An email on working days, Dubai time</span>
          </div>
          <div className="flex items-center gap-3 text-[13px]">
            <span className="text-io-ink w-[160px]">Evening summary</span>
            <Toggle
              aria-label="Evening summary at 18:30"
              checked={draft.eveningSummary}
              onCheckedChange={(on) => set('eveningSummary', on)}
            />
            <span className="text-io-ink-3 text-[12px]">18:30, what moved today</span>
          </div>
        </div>
      </Card>

      <PushDevices devices={page.devices} available={page.pushAvailable} />
    </div>
  )
}
