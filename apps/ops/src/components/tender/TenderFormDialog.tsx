'use client'

import { Button } from '@indus/ops-ui/controls'
import { Modal } from '@indus/ops-ui/overlay'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import {
  flagTenderAction,
  tenderFormAction,
  updateTenderDatesAction,
} from '../../app/(console)/enquiries/[ref]/tender/actions/tender'
import type { TenderForm } from '../../server/tenders/flag'

/**
 * "Mark as tender" and "Edit tender dates" (S32-T01, board 172): opened by ?tender=flag|edit on any enquiry tab
 * (Radix Dialog: focus trap, Escape, focus return; closing removes the param). Times are entered in the buyer's
 * zone and stored as instants; saving recomputes the working-back plan. A moved reply-by becomes RFQ update
 * proposals in Review, never a send.
 */
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-io-field w-full border px-3 text-[13px] tabular-nums'
const ZONES = [
  ['Asia/Dubai', 'Dubai (UTC+4)'],
  ['Asia/Muscat', 'Muscat (UTC+4)'],
  ['Asia/Riyadh', 'Riyadh (UTC+3)'],
  ['Asia/Qatar', 'Doha (UTC+3)'],
  ['Asia/Kuwait', 'Kuwait (UTC+3)'],
  ['Asia/Bahrain', 'Bahrain (UTC+3)'],
  ['Asia/Baghdad', 'Baghdad (UTC+3)'],
  ['Asia/Kolkata', 'India (UTC+5:30)'],
  ['Africa/Lagos', 'Lagos (UTC+1)'],
  ['Europe/London', 'London'],
] as const

type Fields = TenderForm['fields']

function Labelled({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-io-ink-2 text-[12px] font-medium">
        {label}
        {hint ? <span className="text-io-ink-3 font-normal"> · {hint}</span> : null}
      </span>
      {children}
    </label>
  )
}

export default function TenderFormDialog({ enquiryRef }: { enquiryRef: string }) {
  const params = useSearchParams()
  const router = useRouter()
  const path = usePathname()
  const mode = params.get('tender')
  const open = mode === 'flag' || mode === 'edit'
  const [form, setForm] = useState<TenderForm | null>(null)
  const [f, setF] = useState<Fields | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    if (!open) return
    let live = true
    void tenderFormAction({ enquiryRef }).then((r) => {
      if (!live) return
      if (r.success) {
        setForm(r.data)
        setF(r.data.fields)
      } else setError(r.error)
    })
    return () => {
      live = false
    }
  }, [open, enquiryRef])

  const close = () => {
    setError(null)
    const p = new URLSearchParams(params.toString())
    p.delete('tender')
    const q = p.toString()
    router.replace((q ? `${path}?${q}` : path) as never)
  }
  if (!open) return null
  const set = <K extends keyof Fields>(k: K, v: Fields[K]) =>
    setF((x) => (x ? { ...x, [k]: v } : x))
  const zone = ZONES.find(([z]) => z === f?.buyerTimezone)?.[1] ?? f?.buyerTimezone ?? ''
  const save = () =>
    start(async () => {
      if (!form || !f) return
      setError(null)
      const fields = {
        ...f,
        bidValidityDays: f.bidValidityDays ? Number(f.bidValidityDays) : null,
      }
      const r =
        form.mode === 'flag'
          ? await flagTenderAction({ enquiryRef, fields })
          : await updateTenderDatesAction({ enquiryRef, version: form.version, fields })
      if (!r.success) {
        setError(r.error)
        return
      }
      router.push(`/enquiries/${enquiryRef}/tender/timeline` as never)
      router.refresh()
    })
  const editing = form?.mode === 'edit'
  return (
    <Modal
      open={open}
      onOpenChange={(o) => (o ? undefined : close())}
      title={editing ? 'Edit tender dates' : `Mark ${enquiryRef} as tender`}
      width={720}
      note={
        error ? (
          <span role="alert" className="text-io-bad">
            {error}
          </span>
        ) : editing ? (
          'Saving recomputes the plan. A moved reply-by is proposed to suppliers in Review.'
        ) : (
          'The plan is worked back from the closing time.'
        )
      }
      actions={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={pending}
            disabled={pending || !f || !f.tenderRef.trim() || !f.closingAt}
            onClick={save}
          >
            {editing ? 'Save dates' : 'Mark as tender'}
          </Button>
        </>
      }
    >
      {!f || !form ? (
        <p className="text-io-ink-2 m-0 text-[12.5px]">{error ?? 'Loading…'}</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Labelled label="Tender reference">
            <input
              className={field}
              value={f.tenderRef}
              onChange={(e) => set('tenderRef', e.target.value)}
              required
            />
          </Labelled>
          <Labelled label="Buyer">
            <input className={field} value={form.buyerName ?? 'The enquiry’s client'} readOnly />
          </Labelled>
          <Labelled label="Submission">
            <select
              className={field}
              value={f.submissionMethod}
              onChange={(e) =>
                set('submissionMethod', e.target.value as Fields['submissionMethod'])
              }
            >
              <option value="portal">Procurement portal</option>
              <option value="email">Email</option>
              <option value="hand_delivery">Hand delivery</option>
            </select>
          </Labelled>
          <Labelled label="Portal link">
            <input
              className={field}
              type="url"
              value={f.portalUrl}
              onChange={(e) => set('portalUrl', e.target.value)}
              disabled={f.submissionMethod !== 'portal'}
            />
          </Labelled>
          <Labelled label="Buyer time zone">
            <select
              className={field}
              value={f.buyerTimezone}
              onChange={(e) => set('buyerTimezone', e.target.value)}
            >
              {ZONES.map(([z, l]) => (
                <option key={z} value={z}>
                  {l}
                </option>
              ))}
            </select>
          </Labelled>
          <Labelled label="Issued">
            <input
              className={field}
              type="date"
              value={f.issuedAt}
              onChange={(e) => set('issuedAt', e.target.value)}
            />
          </Labelled>
          <Labelled label="TQ deadline" hint={zone}>
            <input
              className={field}
              type="datetime-local"
              value={f.tqDeadline}
              onChange={(e) => set('tqDeadline', e.target.value)}
            />
          </Labelled>
          <Labelled label="Site visit" hint={zone}>
            <input
              className={field}
              type="datetime-local"
              value={f.siteVisitAt}
              onChange={(e) => set('siteVisitAt', e.target.value)}
            />
          </Labelled>
          <Labelled label="Clarifications close" hint={zone}>
            <input
              className={field}
              type="datetime-local"
              value={f.clarificationsCloseAt}
              onChange={(e) => set('clarificationsCloseAt', e.target.value)}
            />
          </Labelled>
          <Labelled label="Bid closing" hint={zone}>
            <input
              className={field}
              type="datetime-local"
              value={f.closingAt}
              onChange={(e) => set('closingAt', e.target.value)}
              required
            />
          </Labelled>
          <Labelled label="Bid validity" hint="days from closing">
            <input
              className={field}
              type="number"
              min={1}
              max={730}
              value={f.bidValidityDays}
              onChange={(e) => set('bidValidityDays', e.target.value)}
            />
          </Labelled>
          <Labelled label="Award expected">
            <input
              className={field}
              type="date"
              value={f.awardExpectedAt}
              onChange={(e) => set('awardExpectedAt', e.target.value)}
            />
          </Labelled>
          <label className="text-io-ink-2 flex items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              className="io-focus"
              checked={f.bidBondRequired}
              onChange={(e) => set('bidBondRequired', e.target.checked)}
            />
            Bid bond required
          </label>
          <label className="text-io-ink-2 flex items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              className="io-focus"
              checked={f.portalRegistrationRequired}
              onChange={(e) => set('portalRegistrationRequired', e.target.checked)}
            />
            Portal registration required
          </label>
        </div>
      )}
    </Modal>
  )
}
