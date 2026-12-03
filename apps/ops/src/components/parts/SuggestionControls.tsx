'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  declineSuggestionAction,
  previewPayloadAction,
  sendSuggestionsAction,
} from '../../app/(console)/parts/catalogue-suggestions/actions/suggestions'

/** Board 166 · the suggestion controls (S29-T05). */
export function SendSuggestions({
  n,
  disabledReason,
}: {
  n: number
  disabledReason: string | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  return (
    <span className="flex items-center gap-2">
      <Button
        variant="primary"
        disabled={pending || !!disabledReason}
        onClick={() =>
          start(async () => {
            setMessage(null)
            const r = await sendSuggestionsAction({})
            if (!r.success) return setMessage(r.error)
            const t = r.data as Record<string, number>
            setMessage(
              Object.entries(t)
                .map(([k, v]) => `${v} ${k.replace('_', ' ')}`)
                .join(' · ') || 'Nothing to send.'
            )
            router.refresh()
          })
        }
      >
        {n ? `Send ${n} to website team` : 'Send to website team'}
      </Button>
      {disabledReason || message ? (
        <output className="text-io-ink-2 text-[12px]">{message ?? disabledReason}</output>
      ) : null}
    </span>
  )
}

export function SuggestionRowActions({ id, canDecline }: { id: string; canDecline: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [json, setJson] = useState<string | null>(null)
  const [free, setFree] = useState<boolean | null>(null)
  return (
    <span className="flex flex-col gap-1">
      <span className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await previewPayloadAction({ id })
              if (r.success) {
                setJson(r.data.json)
                setFree(r.data.supplierFree)
              }
            })
          }
        >
          Preview payload
        </Button>
        {canDecline ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await declineSuggestionAction({ id })
                router.refresh()
              })
            }
          >
            Decline
          </Button>
        ) : null}
      </span>
      {json ? (
        <div className="flex flex-col gap-1">
          <span className={free ? 'text-io-ok text-[12px]' : 'text-io-bad text-[12px]'}>
            {free ? 'Checked · no supplier names' : 'Names a supplier: it will not be sent'}
          </span>
          <pre className="bg-io-well rounded-io-ctl text-io-ink-2 m-0 max-h-48 overflow-auto p-2 text-[11.5px] whitespace-pre-wrap">
            {json}
          </pre>
        </div>
      ) : null}
    </span>
  )
}
