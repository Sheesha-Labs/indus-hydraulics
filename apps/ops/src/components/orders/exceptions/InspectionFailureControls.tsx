'use client'

import { OptionGroup } from '@indus/ops-ui/assistant'
import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  allocateCostAction,
  clientDateAction,
  draftInspectionEmailAction,
  openInspectionFailureAction,
  reinspectionAction,
  reworkPlanAction,
} from '../../../app/(console)/orders/[ref]/exceptions/actions/inspection'

/** Board 196 · the failed-inspection loop's controls (S28-T02). */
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

export function OpenFailure({
  orderRef,
  inspectionId,
}: {
  orderRef: string
  inspectionId: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => run(() => openInspectionFailureAction({ orderRef, inspectionId }))}
      >
        Open the exception
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function ReworkForm({
  orderRef,
  exceptionId,
  current,
}: {
  orderRef: string
  exceptionId: string
  current: string | null
}) {
  const { pending, message, run } = useRun()
  const [date, setDate] = useState(current ?? '')
  const [note, setNote] = useState('')
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <label className="text-io-ink-3 flex items-center gap-2">
        Rework ready by
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.currentTarget.value)}
          className={field}
        />
      </label>
      <input
        aria-label="Note from the supplier's plan"
        placeholder="Fix (e.g. lap seats and retest)"
        value={note}
        onChange={(e) => setNote(e.currentTarget.value)}
        className={`${field} min-w-56 flex-1`}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !date}
        onClick={() =>
          run(
            () =>
              reworkPlanAction({
                orderRef,
                exceptionId,
                reworkReadyBy: date,
                note: note.trim() || null,
              }),
            'Rework plan recorded.'
          )
        }
      >
        Record plan
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function ReinspectionForm({
  orderRef,
  exceptionId,
  suggested,
}: {
  orderRef: string
  exceptionId: string
  suggested: string | null
}) {
  const { pending, message, run } = useRun()
  const [date, setDate] = useState(suggested ?? '')
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <label className="text-io-ink-3 flex items-center gap-2">
        Re-inspect on
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.currentTarget.value)}
          className={field}
        />
      </label>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !date}
        onClick={() =>
          run(
            () => reinspectionAction({ orderRef, exceptionId, scheduledAt: date }),
            'Re-inspection booked.'
          )
        }
      >
        Book re-inspection
      </Button>
      <Msg m={message} />
    </div>
  )
}

export function CostOptions({
  orderRef,
  exceptionId,
  suggested,
  supplierSub,
  currency,
  decided,
}: {
  orderRef: string
  exceptionId: string
  suggested: 'charge_supplier' | 'indus_absorbs'
  supplierSub: string
  currency: string
  decided: string | null
}) {
  const { pending, message, run } = useRun()
  const [choice, setChoice] = useState<string>(decided ?? suggested)
  const [amount, setAmount] = useState('')
  const [cur, setCur] = useState(currency)
  return (
    <div className="flex flex-col gap-3">
      <OptionGroup
        name="reinspection-cost"
        legend="Who pays the re-inspection"
        value={choice}
        onValueChange={(v) => (decided ? undefined : setChoice(v))}
        items={[
          {
            value: 'charge_supplier',
            title: 'Charge to supplier',
            sub: supplierSub,
            suggested: suggested === 'charge_supplier',
          },
          {
            value: 'indus_absorbs',
            title: 'Indus absorbs',
            suggested: suggested === 'indus_absorbs',
          },
        ]}
      />
      {decided ? null : (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <input
            aria-label="Currency"
            value={cur}
            maxLength={3}
            onChange={(e) => setCur(e.currentTarget.value.toUpperCase())}
            className={`${field} w-16`}
          />
          <input
            aria-label="Re-inspection cost"
            inputMode="decimal"
            placeholder="Cost"
            value={amount}
            onChange={(e) => setAmount(e.currentTarget.value)}
            className={`${field} w-28`}
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={pending || !/^\d+(?:\.\d{1,4})?$/.test(amount)}
            onClick={() =>
              run(
                () =>
                  allocateCostAction({
                    orderRef,
                    exceptionId,
                    optionKey: choice as 'charge_supplier' | 'indus_absorbs',
                    amount,
                    currency: cur,
                  }),
                'Decided · the order is back in production.'
              )
            }
          >
            Decide
          </Button>
          <Msg m={message} />
        </div>
      )}
    </div>
  )
}

export function ApplyClientDate({
  orderRef,
  exceptionId,
  orderLineIds,
  newDate,
}: {
  orderRef: string
  exceptionId: string
  orderLineIds: string[]
  newDate: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () => clientDateAction({ orderRef, exceptionId, orderLineIds, newDate }),
            'Date set on the affected lines.'
          )
        }
      >
        Set on the affected lines
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function DraftButton({
  orderRef,
  exceptionId,
  purpose,
  primary,
  redraft,
}: {
  orderRef: string
  exceptionId: string
  purpose: 'client_update' | 'supplier_rework'
  primary: boolean
  redraft: boolean
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant={primary ? 'primary' : 'secondary'}
        disabled={pending}
        onClick={() =>
          run(
            () => draftInspectionEmailAction({ orderRef, exceptionId, purpose }),
            'Drafted in Review.'
          )
        }
      >
        {redraft ? 'Redraft' : 'Draft for review'}
      </Button>
      <Msg m={message} />
    </span>
  )
}
