'use client'

import { lossGap, LOST_REASON_LABEL, LOST_REASONS, type LostReasonKey } from '@indus/ops-core'
import { Button, Choices, Toggle } from '@indus/ops-ui/controls'
import { Modal } from '@indus/ops-ui/overlay'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import {
  closeEnquiryLostAction,
  closeFormAction,
} from '../../../app/(console)/enquiries/[ref]/actions/close'
import { createOrderFromPoAction } from '../../../app/(console)/enquiries/[ref]/quotation/actions/po-check'
import type { CloseForm } from '../../../server/enquiry/close'

/**
 * Board 29 · Close as won or lost (S22-T05): opened by ?close=won|lost on any enquiry tab (Radix Dialog: focus trap,
 * Escape, focus return; closing removes the param). Won needs the client's PO: with a PO check it creates the order;
 * without one it says how to get the PO in. Lost records the reason, the winning price and its gap, supplier price
 * flags and a lesson, and drafts not-chosen notes when asked.
 */
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-field w-full border px-3 text-[13px] tabular-nums'
const money = (ccy: string, n: number) =>
  `${ccy} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`

export default function CloseEnquiryModal({ enquiryRef }: { enquiryRef: string }) {
  const params = useSearchParams()
  const router = useRouter()
  const path = usePathname()
  const mode = params.get('close')
  const open = mode === 'won' || mode === 'lost'
  const [form, setForm] = useState<CloseForm | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [reason, setReason] = useState<LostReasonKey>('price')
  const [note, setNote] = useState('')
  const [winning, setWinning] = useState('')
  const [lostTo, setLostTo] = useState('')
  const [flags, setFlags] = useState<string[]>([])
  const [lesson, setLesson] = useState('')
  const [notify, setNotify] = useState(true)

  useEffect(() => {
    if (!open) return
    let live = true
    void closeFormAction({ enquiryRef }).then((r) => {
      if (!live) return
      if (r.success) setForm(r.data)
      else setError(r.error)
    })
    return () => {
      live = false
    }
  }, [open, enquiryRef])

  const close = () => {
    const p = new URLSearchParams(params.toString())
    p.delete('close')
    const q = p.toString()
    router.replace((q ? `${path}?${q}` : path) as never)
  }
  const q = form?.quotation
  const gap = q
    ? lossGap({
        winning: winning ? Number(winning) : null,
        ourTotal: q.total,
        landedTotal: q.landedTotal,
      })
    : null

  const won = mode === 'won'
  return (
    <Modal
      open={open}
      onOpenChange={(o) => (o ? undefined : close())}
      title={won ? `Close ${enquiryRef} as won` : `Close ${enquiryRef} as lost`}
      width={560}
      actions={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          {won ? (
            form?.poCheck && !form.poCheck.orderRef ? (
              <Button
                variant="primary"
                busy={pending}
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    setError(null)
                    const r = await createOrderFromPoAction({
                      enquiryRef,
                      poCheckId: form.poCheck!.id,
                    })
                    if (r && !r.success) setError(r.error)
                  })
                }
              >
                Close as won
              </Button>
            ) : null
          ) : (
            <Button
              variant="navy"
              busy={pending}
              disabled={pending || !form || (reason === 'other' && note.trim().length < 3)}
              onClick={() =>
                start(async () => {
                  setError(null)
                  const r = await closeEnquiryLostAction({
                    enquiryRef,
                    enquiryId: form!.enquiryId,
                    reason,
                    note: note.trim() || null,
                    winningPrice: winning ? Number(winning) : null,
                    winningCcy: winning ? (q?.currency ?? null) : null,
                    lostToName: lostTo.trim() || null,
                    supplierFlags: (form?.suppliers ?? []).filter((s) =>
                      flags.includes(s.companyId)
                    ),
                    lesson: lesson.trim() || null,
                    notifySuppliers: notify,
                  })
                  if (r.success) close()
                  else setError(r.error)
                })
              }
            >
              Close as lost
            </Button>
          )}
        </>
      }
    >
      {!form ? (
        <p className="text-io-ink-2 m-0 text-[12.5px]">{error ?? 'Loading…'}</p>
      ) : won ? (
        form.poCheck?.orderRef ? (
          <p className="m-0 text-[13px]">
            The order is created:{' '}
            <a
              className="text-io-accent io-focus rounded-io-tag"
              href={`/orders/${form.poCheck.orderRef}/confirmation`}
            >
              {form.poCheck.orderRef}
            </a>
            .
          </p>
        ) : form.poCheck ? (
          <div className="flex flex-col gap-3 text-[13px]">
            <dl className="m-0 grid grid-cols-2 gap-3">
              <div>
                <dt className="text-io-ink-2 text-[12.5px]">Client PO</dt>
                <dd className="m-0">{form.poCheck.clientPoNumber ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-io-ink-2 text-[12.5px]">Won value</dt>
                <dd className="m-0 tabular-nums">
                  {q ? money(q.currency, form.poCheck.poTotal) : '—'}
                </dd>
              </div>
            </dl>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              Moves to fulfilment. Suppliers whose quotes were not selected are told the enquiry is
              closed. Every difference on the PO check must be decided first.
            </p>
          </div>
        ) : (
          <p className="m-0 text-[13px] leading-[1.55]">
            A won enquiry needs the client’s PO. Link the PO email from Mail, or reply in the
            quotation thread with it, and the PO check opens.
          </p>
        )
      ) : (
        <div className="flex flex-col gap-4 text-[12.5px]">
          <div className="flex flex-col gap-1.5">
            <span>Main reason</span>
            <Choices
              aria-label="Main reason"
              size="sm"
              value={reason}
              onValueChange={setReason}
              options={LOST_REASONS.map((r) => ({ value: r, label: LOST_REASON_LABEL[r] }))}
            />
          </div>
          {reason === 'other' ? (
            <label className="flex flex-col gap-1.5">
              <span>Why</span>
              <input
                value={note}
                onChange={(e) => setNote(e.currentTarget.value)}
                className={field}
              />
            </label>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span>Winning price, if known ({q?.currency ?? '—'})</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={winning}
                onChange={(e) => setWinning(e.currentTarget.value)}
                className={field}
              />
            </label>
            <div className="flex flex-col gap-1.5">
              <span>Gap to our quote</span>
              <p
                className={`rounded-io-ctl h-io-field m-0 flex items-center px-3 ${gap?.sentence ? 'bg-io-bad-tint text-io-bad' : 'bg-io-fill text-io-ink-3'}`}
              >
                {form.canSeeMargins
                  ? (gap?.sentence ?? '—')
                  : gap?.gapPct !== null && gap?.gapPct !== undefined
                    ? `${gap.gapPct}%`
                    : '—'}
              </p>
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span>Who won (optional)</span>
            <input
              value={lostTo}
              onChange={(e) => setLostTo(e.currentTarget.value)}
              className={field}
            />
          </label>
          {form.suppliers.length ? (
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1">Flag prices for review</legend>
              {form.suppliers.map((s) => (
                <label key={s.companyId} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="io-focus"
                    checked={flags.includes(s.companyId)}
                    onChange={(e) =>
                      setFlags(
                        e.currentTarget.checked
                          ? [...flags, s.companyId]
                          : flags.filter((x) => x !== s.companyId)
                      )
                    }
                  />
                  Flag {s.name}’s {s.trade ?? ''} prices for review
                </label>
              ))}
            </fieldset>
          ) : null}
          <label className="flex flex-col gap-1.5">
            <span>What should we do differently? (optional)</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={lesson}
              onChange={(e) => setLesson(e.currentTarget.value)}
              className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[13px]"
            />
          </label>
          <Toggle
            checked={notify}
            onCheckedChange={setNotify}
            label="Tell the suppliers we asked that the enquiry is closed"
          />
        </div>
      )}
      {error && form ? (
        <p role="alert" className="text-io-bad m-0 mt-3 text-[12.5px]">
          {error}
        </p>
      ) : null}
    </Modal>
  )
}
