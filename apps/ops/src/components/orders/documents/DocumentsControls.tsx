'use client'

import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  buildPackAction,
  generatePlAction,
  notApplicableAction,
  requestDocumentAction,
} from '../../../app/(console)/orders/[ref]/documents/actions/documents'

/** Board 44 · the Documents tab's controls (S26-T01). The checks run on the server. */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, done: (d: unknown) => string | null = () => null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done(r.data))
      router.refresh()
    })
  return { pending, message, run, setMessage }
}
const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null

export function RequestDoc({
  orderRef,
  requirementId,
  again,
}: {
  orderRef: string
  requirementId: string
  again: boolean
}) {
  const { pending, message, run } = useRun()
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () => requestDocumentAction({ orderRef, requirementId }),
            () => 'Drafted in Review.'
          )
        }
      >
        {again ? 'Ask again' : 'Request'}
      </Button>
      <Msg m={message} />
    </>
  )
}

export function NotApplicable({
  orderRef,
  requirementId,
  on,
}: {
  orderRef: string
  requirementId: string
  on: boolean
}) {
  const { pending, run } = useRun()
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => run(() => notApplicableAction({ orderRef, requirementId, on: !on }))}
    >
      {on ? 'Require' : 'Not needed'}
    </Button>
  )
}

export function GeneratePl({
  orderRef,
  shipmentId,
  label,
}: {
  orderRef: string
  shipmentId: string
  label: string | null
}) {
  const { pending, message, run } = useRun()
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(
            () => generatePlAction({ orderRef, shipmentId }),
            () => 'Packing list generated.'
          )
        }
      >
        Generate{label ? ` ${label}` : ''}
      </Button>
      <Msg m={message} />
    </>
  )
}

export function BuildPack({
  orderRef,
  isOwner,
  built,
}: {
  orderRef: string
  isOwner: boolean
  built: boolean
}) {
  const { pending, message, run } = useRun()
  const [blocked, setBlocked] = useState<Array<{ file: string; finding: string }>>([])
  const [reason, setReason] = useState('')
  const certOnly = blocked.length > 0 && blocked.every((b) => /letterhead/.test(b.finding))
  return (
    <div className="flex flex-col items-end gap-2 text-[12.5px]">
      <Button
        variant="primary"
        disabled={pending}
        onClick={() =>
          run(
            () =>
              buildPackAction({
                orderRef,
                overrideReason:
                  certOnly && isOwner && reason.trim().length >= 3 ? reason.trim() : null,
              }),
            (d) => {
              const o = d as {
                documentId?: string
                blocked?: Array<{ file: string; finding: string }>
              }
              setBlocked(o.blocked ?? [])
              return o.blocked
                ? `Blocked: ${o.blocked.length} finding${o.blocked.length === 1 ? '' : 's'}.`
                : 'Client pack built.'
            }
          )
        }
      >
        {built ? 'Rebuild client pack' : 'Build client pack'}
      </Button>
      {blocked.length ? (
        <ul className="text-io-bad m-0 list-none p-0 text-right text-[12px]">
          {blocked.map((b, n) => (
            <li key={n}>
              {b.file}: {b.finding}
            </li>
          ))}
        </ul>
      ) : null}
      {certOnly && isOwner ? (
        <label className="flex items-center gap-2">
          Override with a reason
          <input
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2"
          />
        </label>
      ) : null}
      <Msg m={message} />
    </div>
  )
}
