'use client'

import { OptionGroup } from '@indus/ops-ui/assistant'
import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  backToBackAction,
  claimPositionAction,
  closeClaimAction,
  draftClaimAction,
  openClaimAction,
  partyOutcomeAction,
} from '../../../app/(console)/orders/[ref]/exceptions/actions/claims'

/** Board 199 · claims: the controls (S28-T05). */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px] tabular-nums'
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

export function OpenFromRemark({
  orderRef,
  shipmentId,
  orderLineId,
  qty,
  note,
}: {
  orderRef: string
  shipmentId: string
  orderLineId: string
  qty: number | null
  note: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(() => openClaimAction({ orderRef, shipmentId, orderLineId, qty, description: note }))
        }
      >
        Open a claim
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function PositionForm({
  orderRef,
  exceptionId,
  decided,
}: {
  orderRef: string
  exceptionId: string
  decided: string | null
}) {
  const { pending, message, run } = useRun()
  const [position, setPosition] = useState(decided ?? 'accept_replace')
  const [cost, setCost] = useState('')
  const [ccy, setCcy] = useState('AED')
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-col gap-3">
      <OptionGroup
        name="claim-position"
        legend="Indus position"
        value={position}
        onValueChange={(v) => (decided ? undefined : setPosition(v))}
        items={[
          {
            value: 'accept_replace',
            title: 'Accept · replace',
            sub: 'Replace the affected quantity',
            suggested: true,
          },
          { value: 'repair', title: 'Accept · repair', sub: 'Repair at our cost' },
          {
            value: 'credit_note',
            title: 'Accept · credit note',
            sub: 'The client keeps the goods',
          },
          { value: 'reject', title: 'Reject', sub: 'Needs a reason' },
        ]}
      />
      {decided ? null : (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          {position !== 'reject' ? (
            <>
              <input
                aria-label="Currency"
                value={ccy}
                maxLength={3}
                onChange={(e) => setCcy(e.currentTarget.value.toUpperCase())}
                className={`${field} w-16`}
              />
              <input
                aria-label="Cost to put it right"
                placeholder="Cost to put it right"
                inputMode="decimal"
                value={cost}
                onChange={(e) => setCost(e.currentTarget.value)}
                className={`${field} w-36`}
              />
            </>
          ) : (
            <input
              aria-label="Why the claim is rejected"
              placeholder="Why the claim is rejected"
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
              className={`${field} min-w-56 flex-1`}
            />
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              run(
                () =>
                  claimPositionAction({
                    orderRef,
                    exceptionId,
                    position: position as 'accept_replace' | 'repair' | 'credit_note' | 'reject',
                    replacementCost: /^\d+(?:\.\d{1,4})?$/.test(cost) ? cost : null,
                    currency: /^[A-Z]{3}$/.test(ccy) ? ccy : null,
                    reason: reason.trim() || null,
                  }),
                'Position taken.'
              )
            }
          >
            Take this position
          </Button>
          <Msg m={message} />
        </div>
      )}
    </div>
  )
}

export function BackToBack({
  orderRef,
  exceptionId,
  kind,
  currency,
}: {
  orderRef: string
  exceptionId: string
  kind: 'forwarder' | 'insurer' | 'supplier'
  currency: string
}) {
  const { pending, message, run } = useRun()
  const [amount, setAmount] = useState('')
  const [ccy, setCcy] = useState(currency)
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
      <input
        aria-label="Currency"
        value={ccy}
        maxLength={3}
        onChange={(e) => setCcy(e.currentTarget.value.toUpperCase())}
        className={`${field} w-14`}
      />
      <input
        aria-label="Amount claimed"
        placeholder="Amount"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.currentTarget.value)}
        className={`${field} w-24`}
      />
      <Button
        size="sm"
        variant="ghost"
        disabled={pending || !/^\d+(?:\.\d{1,4})?$/.test(amount)}
        onClick={() =>
          run(() =>
            backToBackAction({
              orderRef,
              exceptionId,
              kind,
              companyId: null,
              amount,
              currency: ccy,
            })
          )
        }
      >
        Claim
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function PartyOutcome({
  orderRef,
  exceptionId,
  partyId,
}: {
  orderRef: string
  exceptionId: string
  partyId: string
}) {
  const { pending, message, run } = useRun()
  const [agreed, setAgreed] = useState('')
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
      <input
        aria-label="Amount agreed"
        placeholder="Agreed"
        inputMode="decimal"
        value={agreed}
        onChange={(e) => setAgreed(e.currentTarget.value)}
        className={`${field} w-24`}
      />
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(() =>
            partyOutcomeAction({
              orderRef,
              exceptionId,
              partyId,
              outcome: 'resolved',
              amountAgreed: /^\d+(?:\.\d{1,4})?$/.test(agreed) ? agreed : null,
            })
          )
        }
      >
        Agreed
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(() =>
            partyOutcomeAction({
              orderRef,
              exceptionId,
              partyId,
              outcome: 'rejected',
              amountAgreed: null,
            })
          )
        }
      >
        Rejected
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function DraftClaim({
  orderRef,
  exceptionId,
  to,
  primary,
  label,
}: {
  orderRef: string
  exceptionId: string
  to: 'forwarder' | 'insurer' | 'supplier' | 'client'
  primary: boolean
  label: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant={primary ? 'primary' : 'secondary'}
        disabled={pending}
        onClick={() =>
          run(() => draftClaimAction({ orderRef, exceptionId, to }), 'Drafted in Review.')
        }
      >
        {label}
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function CloseClaim({ orderRef, exceptionId }: { orderRef: string; exceptionId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () => closeClaimAction({ orderRef, exceptionId }),
            'Closed · net cost written to profit.'
          )
        }
      >
        Close the claim
      </Button>
      <Msg m={message} />
    </span>
  )
}
