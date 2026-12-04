'use client'

import { Button } from '@indus/ops-ui/controls'
import { Modal, useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  recordAddendumAction,
  requireBidBondAction,
  requirePortalRegistrationAction,
} from '../../app/(console)/enquiries/[ref]/tender/actions/states'

const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-field w-full border px-3 text-[13px] tabular-nums'

/**
 * Board 177's entries (S32-T06): record an addendum (dates moved, quantities changed), a bid bond and a portal
 * registration. Quiet links on the Tender card: none of them is the page's primary.
 */
export default function TenderStateControls({
  enquiryRef,
  bidBondRequired,
  portalRegistrationRequired,
}: {
  enquiryRef: string
  bidBondRequired: boolean
  portalRegistrationRequired: boolean
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [open, setOpen] = useState<'addendum' | 'bond' | null>(null)
  const [pending, start] = useTransition()
  const [summary, setSummary] = useState('')
  const [closing, setClosing] = useState('')
  const [tq, setTq] = useState('')
  const [qty, setQty] = useState('')
  const [pct, setPct] = useState('')
  const [amount, setAmount] = useState('')
  const [ccy, setCcy] = useState('AED')
  const [days, setDays] = useState('')
  const done = (r: { success: boolean; error?: string }, title: string) => {
    if (!r.success) toast({ kind: 'error', title: r.error ?? 'Something went wrong' })
    else {
      toast({ kind: 'success', title })
      setOpen(null)
      router.refresh()
    }
  }
  const quantities = qty
    .split(/[,;\n]+/)
    .map((s) => /^\s*(?:line\s*)?(\d+)\s*[:=→-]+\s*(\d+(?:\.\d+)?)\s*$/i.exec(s))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ lineNo: Number(m[1]), qty: m[2]! }))
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      <Button variant="link" size="xs" onClick={() => setOpen('addendum')}>
        Record addendum
      </Button>
      {!bidBondRequired ? (
        <Button variant="link" size="xs" onClick={() => setOpen('bond')}>
          Bid bond required
        </Button>
      ) : null}
      {!portalRegistrationRequired ? (
        <Button
          variant="link"
          size="xs"
          disabled={pending}
          onClick={() =>
            start(async () =>
              done(await requirePortalRegistrationAction({ enquiryRef }), 'Registration task added')
            )
          }
        >
          Portal registration required
        </Button>
      ) : null}
      <Modal
        open={open === 'addendum'}
        onOpenChange={(o) => (o ? undefined : setOpen(null))}
        title="Record an addendum"
        note="A moved closing recalculates the plan; a quantity change asks the suppliers on that line to revise (in Review)."
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={pending}
              disabled={pending || summary.trim().length < 3}
              onClick={() =>
                start(async () => {
                  const r = await recordAddendumAction({
                    enquiryRef,
                    summary,
                    closingMovedTo: closing || null,
                    tqDeadlineMovedTo: tq || null,
                    quantities,
                  })
                  done(r, r.success ? r.data.sentence : '')
                })
              }
            >
              Apply addendum
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">What it changes</span>
            <input className={field} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Closing moved to · buyer’s time</span>
            <input
              className={field}
              type="datetime-local"
              value={closing}
              onChange={(e) => setClosing(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">TQ deadline moved to · buyer’s time</span>
            <input
              className={field}
              type="datetime-local"
              value={tq}
              onChange={(e) => setTq(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Quantities · “line 1: 60, line 4: 8”</span>
            <input className={field} value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
        </div>
      </Modal>
      <Modal
        open={open === 'bond'}
        onOpenChange={(o) => (o ? undefined : setOpen(null))}
        title="Bid bond required"
        note="The Assistant doesn’t arrange it; the task tracks the bank’s reference."
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={pending}
              onClick={() =>
                start(async () =>
                  done(
                    await requireBidBondAction({
                      enquiryRef,
                      pct: pct || null,
                      amount: amount || null,
                      currency: amount ? ccy : null,
                      bank: null,
                      validDays: days ? Number(days) : null,
                    }),
                    'Bid bond task added'
                  )
                )
              }
            >
              Add the task
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Percent of bid</span>
            <input className={field} value={pct} onChange={(e) => setPct(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Valid · days</span>
            <input className={field} value={days} onChange={(e) => setDays(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Amount</span>
            <input className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Currency</span>
            <input
              className={field}
              value={ccy}
              maxLength={3}
              onChange={(e) => setCcy(e.target.value.toUpperCase())}
            />
          </label>
        </div>
      </Modal>
    </div>
  )
}
