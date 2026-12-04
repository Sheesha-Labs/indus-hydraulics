'use client'

import { Button } from '@indus/ops-ui/controls'
import { Modal, useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { addManualFxRateAction } from '../../app/(console)/settings/pricing/actions/pricing'

const FRAME =
  'io-focus-field border-io-stroke bg-io-card text-io-ink rounded-io-ctl h-io-field w-full min-w-0 border px-3 text-[13px]'

/**
 * "Add a manual rate" (S34-T02, ADR-18): the rate as printed, its unit, the date and where it comes from. Stored
 * beside the Central Bank's rates and used only for a day the Central Bank has none; never replaces one.
 */
export default function ManualRateDialog() {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({
    currency: 'USD',
    rateDate: '',
    printedRate: '',
    quoteUnit: '1',
    note: '',
  })
  const [pending, start] = useTransition()
  const { toast } = useToast()
  const router = useRouter()
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((s) => ({ ...s, [k]: e.target.value }))
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Add a manual rate
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Add a manual rate"
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={pending}
              onClick={() =>
                start(async () => {
                  const r = await addManualFxRateAction({
                    currency: f.currency.trim().toUpperCase(),
                    rateDate: f.rateDate,
                    printedRate: f.printedRate.trim(),
                    quoteUnit: Number(f.quoteUnit) as 1 | 100 | 1000,
                    note: f.note,
                  })
                  if (!r.success) {
                    toast({ kind: 'error', title: r.error })
                    return
                  }
                  toast({
                    kind: 'success',
                    title: `Rate stored: AED ${r.data.aedPerUnit} per ${f.currency}`,
                  })
                  setOpen(false)
                  router.refresh()
                })
              }
            >
              Add rate
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-[12.5px]">
          <label className="flex flex-col gap-1.5">
            <span className="text-io-ink-2 font-medium">Currency</span>
            <input value={f.currency} onChange={set('currency')} maxLength={3} className={FRAME} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-io-ink-2 font-medium">Rate date</span>
            <input type="date" value={f.rateDate} onChange={set('rateDate')} className={FRAME} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-io-ink-2 font-medium">AED per unit, as printed</span>
            <input
              inputMode="decimal"
              value={f.printedRate}
              onChange={set('printedRate')}
              className={FRAME}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-io-ink-2 font-medium">Unit</span>
            <select value={f.quoteUnit} onChange={set('quoteUnit')} className={FRAME}>
              <option value="1">1</option>
              <option value="100">100</option>
              <option value="1000">1,000</option>
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1.5">
            <span className="text-io-ink-2 font-medium">Source</span>
            <input
              value={f.note}
              onChange={set('note')}
              placeholder="e.g. Bank letter of 20 Nov"
              className={FRAME}
            />
          </label>
          <p className="text-io-ink-3 col-span-2 m-0 text-[12px]">
            A manual rate sits beside the Central Bank&rsquo;s and is used only for a day it has
            none. It never replaces one.
          </p>
        </div>
      </Modal>
    </>
  )
}
