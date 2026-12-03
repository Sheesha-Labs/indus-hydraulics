'use client'

import { Card } from '@indus/ops-ui/card'
import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import {
  getPushConfig,
  revokePushSubscriptionAction,
  savePushSubscriptionAction,
} from '../../app/(console)/settings/notifications/actions/notifications'
import type { DeviceRow } from '../../server/notify/preferences'

/** "iPhone · Safari" from the browser's own description; good enough to tell two phones apart. */
function deviceLabel(ua: string): string {
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : 'Browser'
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : ''
  return browser ? `${os} · ${browser}` : os
}

function b64ToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replaceAll('-', '+').replaceAll('_', '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

type Support = 'checking' | 'unsupported' | 'ready'

/**
 * Board 181's devices: this person's phones and browsers with push on, "Turn off" per device, and "Turn on phone
 * notifications" for this browser. Permission is asked only on that click; the VAPID key comes from a read
 * action. On iPhone the console must be on the Home Screen first (iOS 16.4 or later).
 */
export default function PushDevices({
  devices,
  available,
}: {
  devices: DeviceRow[]
  available: boolean
}) {
  const router = useRouter()
  const [support, setSupport] = useState<Support>('checking')
  const [message, setMessage] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    const ok =
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    queueMicrotask(() => setSupport(ok ? 'ready' : 'unsupported'))
  }, [])

  const turnOn = () =>
    start(async () => {
      setMessage(null)
      const config = await getPushConfig()
      if (!config.success || !config.data.publicKey) {
        setMessage('Phone notifications are not set up yet.')
        return
      }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setMessage('Notifications are blocked for this site in the browser settings.')
        return
      }
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: b64ToBytes(config.data.publicKey),
        }))
      const json = sub.toJSON()
      const r = await savePushSubscriptionAction({
        endpoint: json.endpoint ?? sub.endpoint,
        keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
        label: deviceLabel(navigator.userAgent),
      })
      if (r.success) router.refresh()
      else setMessage(r.error)
    })

  const turnOff = (id: string) =>
    start(async () => {
      const r = await revokePushSubscriptionAction({ id })
      if (r.success) router.refresh()
      else setMessage(r.error)
    })

  return (
    <Card title="Phones and browsers" titleAs="h2">
      <div className="flex flex-col gap-3 text-[13px]">
        {devices.length === 0 ? (
          <p className="text-io-ink-3 m-0">No device has phone notifications on.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center gap-3">
                <span className="text-io-ink">{d.label}</span>
                <span className="text-io-ink-3 text-[12px]">
                  since {d.addedAt.slice(0, 10)}
                  {d.lastUsedAt ? ` · last sent ${d.lastUsedAt.slice(0, 10)}` : ''}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  disabled={pending}
                  onClick={() => turnOff(d.id)}
                >
                  Turn off
                </Button>
              </li>
            ))}
          </ul>
        )}
        {available ? (
          support === 'unsupported' ? (
            <p className="text-io-ink-3 m-0">
              This browser cannot receive notifications. On iPhone, add Indus Operations to your
              Home Screen first (iOS 16.4 or later), then open it from there.
            </p>
          ) : (
            <div className="flex items-center gap-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={pending || support !== 'ready'}
                onClick={turnOn}
              >
                Turn on phone notifications
              </Button>
              <span className="text-io-ink-3 text-[12px]">
                On iPhone, add Indus Operations to your Home Screen first (iOS 16.4 or later).
              </span>
            </div>
          )
        ) : (
          <p className="text-io-ink-3 m-0">
            Phone notifications are not set up yet. Urgent alerts come by email until they are.
          </p>
        )}
        {message ? (
          <p role="alert" className="text-io-bad m-0">
            {message}
          </p>
        ) : null}
      </div>
    </Card>
  )
}
