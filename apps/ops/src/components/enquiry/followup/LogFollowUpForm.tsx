'use client'

import { counterOfferMarginPct } from '@indus/ops-core'
import { Button, RadioGroup, Segmented, Select, Toggle } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { logFollowUpAction } from '../../../app/(console)/enquiries/[ref]/activity/actions/follow-up'
import type { FollowUpBoard } from '../../../data/followup'

/**
 * Board 67 · Log a follow-up (S22-T02): channel, what the client said, client status and probability (the
 * status's default unless typed), expected PO, next touch; the options (pause reminders, ask suppliers to hold
 * prices, prepare a split quotation); and the client's response, which routes the next step. A counter-offer
 * shows the margin at the target price (only to a viewer who may see margins). One primary: Save follow-up.
 */
type Response = 'still_deciding' | 'asks_for_changes' | 'counter_offer' | 'purchase_order' | 'lost'

const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-field w-full border px-3 text-[13px] tabular-nums'

export default function LogFollowUpForm({ board }: { board: FollowUpBoard }) {
  const q = board.quotation!
  const router = useRouter()
  const [pending, start] = useTransition()
  const [channel, setChannel] = useState<'call' | 'email' | 'meeting'>('call')
  const [summary, setSummary] = useState('')
  const [status, setStatus] = useState<string>(q.clientStatus ?? '')
  const [probability, setProbability] = useState<string>(q.probabilityPct?.toString() ?? '')
  const [typedProbability, setTyped] = useState(false)
  const [expectedPo, setExpectedPo] = useState(q.expectedPoAt ?? '')
  const [nextTouch, setNextTouch] = useState(q.nextTouchAt ?? '')
  const [nextChannel, setNextChannel] = useState<'call' | 'email' | 'meeting'>('call')
  const [pause, setPause] = useState(false)
  const [hold, setHold] = useState(false)
  const [holdUntil, setHoldUntil] = useState('')
  const [split, setSplit] = useState(false)
  const [response, setResponse] = useState<Response>('still_deciding')
  const [target, setTarget] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const margin =
    response === 'counter_offer' && board.canSeeMargins
      ? counterOfferMarginPct(Number(target), q.landedAed, q.fxToAed)
      : null

  const onStatus = (v: string) => {
    setStatus(v)
    if (!typedProbability)
      setProbability(String(board.statuses.find((s) => s.value === v)?.probability ?? ''))
  }

  return (
    <form
      aria-label="Log a follow-up"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          setMessage(null)
          const r = await logFollowUpAction({
            enquiryRef: board.enquiryRef,
            enquiryId: board.enquiryId,
            quotationId: q.id,
            channel,
            summary,
            clientStatus: (status || null) as never,
            probabilityPct: probability === '' ? null : Number(probability),
            expectedPoAt: expectedPo || null,
            nextTouchAt: nextTouch || null,
            nextTouchChannel: nextTouch ? nextChannel : null,
            options: {
              pauseReminders: pause,
              holdPrices: hold && holdUntil ? holdUntil : null,
              splitQuotation: split,
            },
            response,
            targetPrice: response === 'counter_offer' && target ? Number(target) : null,
          })
          if (!r.success) return setMessage(r.error)
          setSummary('')
          if (r.data.goTo) router.push(r.data.goTo as never)
          else
            setMessage(r.data.nextTouchAt ? `Saved. Next touch ${r.data.nextTouchAt}.` : 'Saved.')
        })
      }}
    >
      <h2 className="io-eyebrow m-0">Log a follow-up</h2>
      <Segmented
        aria-label="Channel"
        size="sm"
        value={channel}
        onValueChange={setChannel}
        options={[
          { value: 'call', label: 'Call' },
          { value: 'email', label: 'Email' },
          { value: 'meeting', label: 'Meeting' },
        ]}
      />
      <label className="flex flex-col gap-1.5 text-[12.5px]">
        <span>What the client said</span>
        <textarea
          required
          rows={4}
          maxLength={2000}
          value={summary}
          onChange={(e) => setSummary(e.currentTarget.value)}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[13px]"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5 text-[12.5px]">
          <span>Client status</span>
          <Select
            size="md"
            value={status}
            onChange={(e) => onStatus(e.currentTarget.value)}
            options={[
              { value: '', label: 'Not set' },
              ...board.statuses.map((s) => ({ value: s.value, label: s.label })),
            ]}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[12.5px]">
          <span>Probability %</span>
          <input
            type="number"
            min={0}
            max={100}
            value={probability}
            onChange={(e) => {
              setTyped(true)
              setProbability(e.currentTarget.value)
            }}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[12.5px]">
          <span>Expected PO</span>
          <input
            type="date"
            value={expectedPo}
            onChange={(e) => setExpectedPo(e.currentTarget.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[12.5px]">
          <span>Next touch</span>
          <span className="flex gap-2">
            <input
              type="date"
              value={nextTouch}
              onChange={(e) => setNextTouch(e.currentTarget.value)}
              className={field}
            />
            <Select
              size="md"
              aria-label="Next touch channel"
              value={nextChannel}
              onChange={(e) => setNextChannel(e.currentTarget.value as never)}
              options={[
                { value: 'call', label: 'Call' },
                { value: 'email', label: 'Email' },
                { value: 'meeting', label: 'Meeting' },
              ]}
            />
          </span>
        </label>
      </div>
      <div className="flex flex-col gap-2.5">
        <Toggle
          checked={pause}
          onCheckedChange={setPause}
          label={`Pause reminders until ${nextTouch || 'the next touch'}`}
          disabled={!nextTouch}
        />
        <Toggle checked={hold} onCheckedChange={setHold} label="Ask suppliers to hold prices" />
        {hold ? (
          <label className="flex items-center gap-2 pl-11 text-[12.5px]">
            <span>Hold to</span>
            <input
              type="date"
              value={holdUntil}
              onChange={(e) => setHoldUntil(e.currentTarget.value)}
              className={`${field} max-w-[180px]`}
            />
          </label>
        ) : null}
        <Toggle checked={split} onCheckedChange={setSplit} label="Prepare a split quotation" />
      </div>
      <RadioGroup<Response>
        name="response"
        legend="Client response"
        value={response}
        onValueChange={setResponse}
        options={[
          {
            value: 'still_deciding',
            label: 'Still deciding',
            sub: 'Log the touch and set the next one',
          },
          {
            value: 'asks_for_changes',
            label: 'Asks for changes',
            sub: 'Moves to Negotiation and adds a “Prepare revision” task',
          },
          {
            value: 'counter_offer',
            label: 'Counter-offer',
            sub: 'Record the client’s target price',
          },
          { value: 'purchase_order', label: 'Purchase order', sub: 'Opens the PO check' },
          { value: 'lost', label: 'Lost', sub: 'Close the enquiry as lost' },
        ]}
      />
      {response === 'counter_offer' ? (
        <label className="flex flex-col gap-1.5 text-[12.5px]">
          <span>Target price ({q.currency})</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={target}
            onChange={(e) => setTarget(e.currentTarget.value)}
            className={field}
          />
          {margin !== null ? (
            <span className={margin < 0 ? 'text-io-bad' : 'text-io-ink-2'}>
              Margin at this price: {margin}%
            </span>
          ) : null}
        </label>
      ) : null}
      {message ? (
        <p role="status" className="text-io-ink-2 m-0 text-[12.5px]">
          {message}
        </p>
      ) : null}
      <div className="border-io-line -mx-5 flex justify-end border-t px-5 pt-4">
        <Button
          type="submit"
          variant="primary"
          busy={pending}
          disabled={pending || summary.trim().length < 3}
        >
          Save follow-up
        </Button>
      </div>
    </form>
  )
}
