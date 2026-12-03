'use client'

import { Button, RadioGroup, Segmented } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  assignLineAction,
  extraFreightPolicyAction,
  keepTogetherAction,
  proposeSplitAction,
  recordConsentAction,
  sendConsentAction,
} from '../../../app/(console)/orders/[ref]/freight/actions/split'

/** Board 72 · the split's controls (S25-T05). Every figure and guard is on the server. */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>

function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, done: string | null = null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done)
      router.refresh()
    })
  return { pending, message, run }
}

const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null

export function ProposeSplit({ orderRef }: { orderRef: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Msg m={message} />
      <Button
        variant="primary"
        disabled={pending}
        onClick={() => run(() => proposeSplitAction({ orderRef }))}
      >
        Propose split
      </Button>
    </span>
  )
}

export function SendToClient({ orderRef }: { orderRef: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Msg m={message} />
      <Button
        variant="primary"
        disabled={pending}
        onClick={() =>
          run(() => sendConsentAction({ orderRef }), 'The request is drafted in Review.')
        }
      >
        Send to client
      </Button>
    </span>
  )
}

export function KeepTogether({
  orderRef,
  disabledReason,
}: {
  orderRef: string
  disabledReason: string | null
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2" title={disabledReason ?? undefined}>
      <Msg m={message} />
      <Button
        variant="secondary"
        disabled={pending || !!disabledReason}
        onClick={() => run(() => keepTogetherAction({ orderRef }))}
      >
        Keep together
      </Button>
    </span>
  )
}

export function LineShipment({
  orderRef,
  orderLineId,
  labels,
  value,
}: {
  orderRef: string
  orderLineId: string
  labels: string[]
  value: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="inline-flex items-center gap-2">
      <Segmented
        aria-label="Shipment"
        size="sm"
        value={value}
        options={labels.map((l) => ({ value: l, label: l }))}
        onValueChange={(label) =>
          !pending && run(() => assignLineAction({ orderRef, orderLineId, label }))
        }
      />
      <Msg m={message} />
    </span>
  )
}

export function PolicyChoice({
  orderRef,
  shipments,
  recommended,
  isOwner,
}: {
  orderRef: string
  shipments: Array<{ id: string; label: string; usd: string | null; policy: string | null }>
  recommended: 'absorb' | 'charge_client'
  isOwner: boolean
}) {
  const { pending, message, run } = useRun()
  const total = shipments
    .reduce((s, x) => s + Number(x.usd ?? 0), 0)
    .toLocaleString('en-US', { maximumFractionDigits: 0 })
  const current = (shipments[0]?.policy as 'absorb' | 'charge_client' | null) ?? recommended
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <RadioGroup
        name="extra-freight"
        legend="Who pays the extra freight"
        hideLegend
        value={current}
        onValueChange={(policy) =>
          run(async () => {
            for (const s of shipments) {
              const r = await extraFreightPolicyAction({ orderRef, shipmentId: s.id, policy })
              if (!r.success) return r
            }
            return { success: true }
          })
        }
        options={[
          {
            value: 'absorb',
            label: `Indus absorbs USD ${total}${recommended === 'absorb' ? ' (recommended)' : ''}`,
            disabled: pending,
          },
          {
            value: 'charge_client',
            label: `Ask the client to pay it${recommended === 'charge_client' ? ' (recommended)' : ''}`,
            ...(isOwner ? {} : { sub: 'Krishan decides' }),
            disabled: pending || !isOwner,
          },
        ]}
      />
      <Msg m={message} />
    </div>
  )
}

export function ConsentButtons({ orderRef }: { orderRef: string }) {
  const { pending, message, run } = useRun()
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <span className="text-io-ink-2">When the client answers, record it here.</span>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(
            () => recordConsentAction({ orderRef, consent: 'given', sourceMessageId: null }),
            'Accepted: shipment A can be booked.'
          )
        }
      >
        Client accepted
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () => recordConsentAction({ orderRef, consent: 'refused', sourceMessageId: null }),
            'Declined: the order ships together.'
          )
        }
      >
        Client declined
      </Button>
      <Msg m={message} />
    </div>
  )
}
