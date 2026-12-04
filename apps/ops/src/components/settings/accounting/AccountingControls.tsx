'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  pauseSyncAction,
  refreshReferenceAction,
  retryPushAction,
  saveAccountantEmailAction,
  saveMappingAction,
} from '../../../app/(console)/settings/accounting/actions/accounting'

/** Board 205 · the Accounting page's controls (S27-T01). */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]'

function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, ok: string | null = null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) {
        setMessage(r.error ?? 'That did not work.')
        return
      }
      setMessage(ok)
      router.refresh()
    })
  return { pending, message, run }
}
const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null

export function MappingSelect({
  section,
  localKey,
  label,
  value,
  options,
  disabled,
}: {
  section: 'tax_rate' | 'account' | 'item' | 'currency'
  localKey: string
  label: string
  value: string | null
  options: Array<{ id: string; name: string; extra?: string }>
  disabled: boolean
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex flex-col gap-1">
      <select
        aria-label={`Zoho ${section.replace('_', ' ')} for ${label}`}
        value={value ?? ''}
        disabled={disabled || pending}
        onChange={(e) => {
          const zohoId = e.currentTarget.value || null
          run(() => saveMappingAction({ section, localKey, zohoId }), 'Saved')
        }}
        className={`${field} min-w-[220px]`}
      >
        <option value="">Not mapped</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
            {o.extra ? ` · ${o.extra}` : ''}
          </option>
        ))}
      </select>
      <Msg m={message} />
    </span>
  )
}

export function RefreshReference() {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => run(() => refreshReferenceAction({}), 'Read again from Zoho')}
      >
        Read Zoho lists again
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function RetryItem({ itemId, mapping }: { itemId: string; mapping: boolean }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => run(() => retryPushAction({ itemId }), 'Queued again')}
      >
        {mapping ? 'Fix mapping · retry' : 'Retry'}
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function PauseSync({ paused }: { paused: boolean }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Msg m={message} />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => run(() => pauseSyncAction({ pause: !paused }))}
      >
        {paused ? 'Resume sync' : 'Pause sync'}
      </Button>
    </span>
  )
}

export function AccountantEmail({ value, version }: { value: string | null; version: number }) {
  const { pending, message, run } = useRun()
  const [email, setEmail] = useState(value ?? '')
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <input
        type="email"
        aria-label="Accountant's email for the month pack"
        placeholder="accountant@example.com"
        value={email}
        onChange={(e) => setEmail(e.currentTarget.value)}
        className={`${field} min-w-[280px]`}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || email.trim() === (value ?? '')}
        onClick={() => run(() => saveAccountantEmailAction({ email, version }), 'Saved')}
      >
        Save
      </Button>
      <Msg m={message} />
    </div>
  )
}
