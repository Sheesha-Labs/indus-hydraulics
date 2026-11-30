'use client'

import { Button, Segmented, Toggle } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  redraftAction,
  setLanguageAction,
  setOptionsAction,
  updateDraftAction,
} from '../../app/(console)/enquiries/[ref]/rfqs/[rfqRef]/actions/draft'
import type { RfqDraftView } from '../../data/rfq-draft'

/**
 * Board 135 / 63 client parts (S12-T04): edit one supplier's email in place (the identifier check runs again on
 * the new text), the RFQ's switches and the language. A switch or language change redrafts the RFQ for every
 * supplier; the page refreshes when the new drafts are in.
 */
type Res = { success: true; data?: unknown } | { success: false; error: string }

function useRun() {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const run = (ok: string, fn: () => Promise<Res>) =>
    start(async () => {
      const r = await fn()
      if (!r.success) toast({ kind: 'error', title: r.error })
      else toast({ kind: 'success', title: ok })
      router.refresh()
    })
  return { pending, run }
}

export function DraftEditor({ view }: { view: RfqDraftView }) {
  const d = view.current?.draft
  const [editing, setEditing] = useState(false)
  const [subject, setSubject] = useState(d?.subject ?? '')
  const [body, setBody] = useState(d?.bodyText ?? '')
  const { pending, run } = useRun()
  if (!d || !view.current) return null
  if (!d.editable) return null
  const base = {
    enquiryId: view.enquiryId,
    enquiryRef: view.enquiryRef,
    rfqId: view.rfqId,
    rfqRef: view.rfqRef,
  }
  if (!editing)
    return (
      <div className="flex gap-2">
        <Button size="sm" onClick={() => setEditing(true)}>
          Edit this email
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run('Redrafting the RFQ', () => redraftAction(base))}
        >
          Redraft
        </Button>
      </div>
    )
  return (
    <form
      aria-label={`Edit the RFQ to ${view.current.supplier}`}
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-5 py-4"
      onSubmit={(e) => {
        e.preventDefault()
        run('Saved; the identifier check ran again', async () => {
          const r = await updateDraftAction({
            ...base,
            recipientId: view.current!.recipientId,
            subject,
            bodyText: body,
          })
          if (r.success) setEditing(false)
          return r
        })
      }}
    >
      <label className="text-io-ink-3 flex flex-col gap-1 text-[12px]">
        Subject
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="rounded-io-ctl border-io-stroke bg-io-card text-io-ink h-io-btn io-focus-field border px-2.5 text-[13px]"
        />
      </label>
      <label className="text-io-ink-3 flex flex-col gap-1 text-[12px]">
        Email
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={18}
          className="rounded-io-ctl border-io-stroke bg-io-card text-io-ink io-focus-field border px-2.5 py-2 text-[13px] leading-[1.5]"
        />
      </label>
      <div className="flex gap-2">
        <Button size="sm" variant="primary" type="submit" disabled={pending}>
          Save and check
        </Button>
        <Button size="sm" type="button" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export function RfqSwitches({ view }: { view: RfqDraftView }) {
  const { pending, run } = useRun()
  const base = {
    enquiryId: view.enquiryId,
    enquiryRef: view.enquiryRef,
    rfqId: view.rfqId,
    rfqRef: view.rfqRef,
  }
  const set = (label: string, options: Parameters<typeof setOptionsAction>[0]['options']) =>
    run(`${label}: redrafting`, () => setOptionsAction({ ...base, options }))
  const o = view.options
  const disabled = !view.canEdit || pending
  return (
    <div className="flex flex-col gap-3">
      <Toggle
        label="A4 RFQ PDF"
        sub="Off by default for suppliers who quote by email"
        checked={o.attachPdf}
        disabled={disabled}
        onCheckedChange={(v) => set('A4 RFQ PDF', { attachPdf: v })}
      />
      <Toggle
        label="Cleaned client datasheet"
        sub={
          o.cleanedDatasheet ??
          'None cleaned yet: a datasheet is attached only when nothing in it names the client'
        }
        checked={o.attachCleanedDatasheet && !!o.cleanedDatasheet}
        disabled={disabled || !o.cleanedDatasheet}
        onCheckedChange={(v) => set('Datasheet', { attachCleanedDatasheet: v })}
      />
      <Toggle
        label="Ask for an alternative make"
        checked={o.askAlternativeMake}
        disabled={disabled}
        onCheckedChange={(v) => set('Alternative make', { askAlternativeMake: v })}
      />
      <Toggle
        label="Show a target price"
        sub={view.round === 1 ? 'Never on the first round' : 'Round ' + view.round}
        checked={o.showTargetPrice}
        disabled={disabled || view.round === 1}
        onCheckedChange={(v) => set('Target price', { showTargetPrice: v })}
      />
    </div>
  )
}

export function LanguageSwitch({ view }: { view: RfqDraftView }) {
  const { pending, run } = useRun()
  const c = view.current
  if (!c) return null
  return (
    <Segmented
      aria-label="Language"
      value={c.language}
      options={[
        { value: 'en', label: 'English' },
        { value: 'en_zh', label: 'English + Chinese line' },
      ]}
      onValueChange={(v) =>
        !view.canEdit || pending
          ? undefined
          : run('Language changed: redrafting', () =>
              setLanguageAction({
                enquiryId: view.enquiryId,
                enquiryRef: view.enquiryRef,
                rfqId: view.rfqId,
                rfqRef: view.rfqRef,
                recipientId: c.recipientId,
                language: v as 'en' | 'en_zh',
              })
            )
      }
    />
  )
}
