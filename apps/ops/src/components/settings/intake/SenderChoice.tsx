'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { useToast } from '@indus/ops-ui/overlay'
import { setVisitorSenderAction } from '../../../app/(console)/settings/intake/visitor-emails/actions/visitor-emails'
import type { VisitorEmailsPage } from '../../../data/intake-settings'

/** Board 236 "Sender · decision" (C26): no-reply with Reply-To sales@ (default), or sales@ via the system sender. */
export default function SenderChoice({
  sender,
  canEdit,
}: {
  sender: VisitorEmailsPage['sender']
  canEdit: boolean
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [mode, setMode] = useState(sender.mode)
  const address = (from: string) => /<([^>]+)>/.exec(from)?.[1] ?? from
  const options = [
    {
      value: 'no_reply' as const,
      title: address(sender.from),
      sub: `System sender; replies go to ${sender.replyTo}`,
    },
    {
      value: 'sales' as const,
      title: `${sender.replyTo} via system sender`,
      sub: 'Replies land in sales@; not sent through anyone’s Gmail',
    },
  ]
  return (
    <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0" disabled={!canEdit || pending}>
      <legend className="sr-only">Visitor email sender</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className={`rounded-io-card flex cursor-pointer items-start gap-3 border px-4 py-3 ${
            mode === o.value ? 'border-io-accent border-2' : 'border-io-line'
          }`}
        >
          <input
            type="radio"
            name="sender"
            value={o.value}
            checked={mode === o.value}
            className="io-focus accent-io-accent mt-1"
            onChange={() => {
              setMode(o.value)
              start(async () => {
                const r = await setVisitorSenderAction({
                  mode: o.value,
                  expectedVersion: sender.version,
                })
                if (!r.success) {
                  setMode(sender.mode)
                  toast({ kind: 'error', title: r.error })
                  return
                }
                toast({ kind: 'success', title: 'Sender saved · awaiting sign-off' })
                router.refresh()
              })
            }}
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-[13px] font-medium">{o.title}</span>
            <span className="text-io-ink-2 text-[12.5px]">{o.sub}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
