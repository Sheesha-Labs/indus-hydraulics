'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Banner } from '@indus/ops-ui/status'
import {
  quotationStateAction,
  setStampModeAction,
} from '../../app/(console)/enquiries/[ref]/quotation/actions/quotation'
import type { QuotationState } from '../../server/quotation/states'

/**
 * Board 161 on the Quotation tab (S17-T07): one banner at a time, most severe first, with its one recovery and
 * "+n more" (C23). Recoveries are the Owner's: make without stamp, send although on credit hold, shorten our
 * validity or send as is, send a failed email again (only on this click; never automatically).
 */
export default function QuotationStateBanner({
  states,
  enquiryRef,
  quotationId,
  version,
}: {
  states: QuotationState[]
  enquiryRef: string
  quotationId: string
  version: number
}) {
  const router = useRouter()
  const [i, setI] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const s = states[Math.min(i, states.length - 1)]
  if (!s) return null
  const run = (p: Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await p
      setError(r.success ? null : (r.error ?? 'It did not work.'))
      router.refresh()
    })
  const base = { enquiryRef, quotationId, version }
  const a = s.action
  const actions = (
    <span className="inline-flex flex-wrap items-center gap-2">
      {a?.kind === 'link' ? (
        <Link className="io-focus underline" href={a.href as Route}>
          {a.label}
        </Link>
      ) : a?.kind === 'no_stamp' ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => run(setStampModeAction({ ...base, mode: 'no_stamp' }))}
        >
          {a.label}
        </Button>
      ) : a?.kind === 'ack_credit' ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() => run(quotationStateAction({ kind: 'ack_credit', ...base }))}
        >
          {a.label}
        </Button>
      ) : a?.kind === 'validity' ? (
        <>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              run(quotationStateAction({ kind: 'validity', ...base, shortenTo: a.shortenTo }))
            }
          >
            {a.label}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => run(quotationStateAction({ kind: 'risk_noted', ...base }))}
          >
            Send as is · risk noted
          </Button>
        </>
      ) : a?.kind === 'resend' ? (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            run(quotationStateAction({ kind: 'resend', enquiryRef, outboundId: a.outboundId }))
          }
        >
          {a.label}
        </Button>
      ) : null}
      {states.length > 1 ? (
        <button
          type="button"
          className="io-focus text-[12px] underline"
          onClick={() => setI((i + 1) % states.length)}
        >
          +{states.length - 1} more
        </button>
      ) : null}
    </span>
  )
  return (
    <div className="flex flex-col gap-1" data-state={s.key}>
      <Banner
        tone={s.tone}
        icon={s.tone === 'info' ? 'n' : s.tone === 'bad' ? 'bad' : 'warn'}
        title={s.title}
        actions={actions}
      >
        {s.text}
      </Banner>
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[12px]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
