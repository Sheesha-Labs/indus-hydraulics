'use client'

import type { OperationPreview } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { Button, Checkbox, Segmented } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import {
  applyOperationAction,
  previewOperation,
  undoOperationAction,
} from '../../actions/link-move-merge'
import { pickEnquiry } from '../../actions/read/enquiry-picker'
import type { LinkPage } from '../../data/link-move-merge'
import type { OperationInput } from '../../server/record-ops/operations'

type Tab = 'move' | 'merge' | 'split'
type Picked = { id: string; ref: string; clientName: string | null }

const FIELD =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field text-io-ink h-9 border px-3 text-[13px]'

function PreviewList({ p }: { p: OperationPreview }) {
  const block = (title: string, rows: string[], tone = 'text-io-ink-2') =>
    rows.length ? (
      <div className="flex flex-col gap-1">
        <span className="io-eyebrow">{title}</span>
        <ul className={`m-0 flex list-none flex-col gap-1 p-0 text-[13px] ${tone}`}>
          {rows.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>
    ) : null
  return (
    <div className="flex flex-col gap-3" data-part="operation-preview">
      {block('Moves with it', p.moves)}
      {block('Created', p.creates)}
      {block('Stays', p.stays)}
      {block('Closes', p.closes)}
      {block('Check', p.warnings, 'text-io-warn')}
      {block('Cannot apply', p.blocks, 'text-io-bad')}
      {p.finalAfterUndo ? (
        <p className="text-io-ink-3 m-0 text-[12px]">
          Undo works for 5 minutes. After that this is final.
        </p>
      ) : (
        <p className="text-io-ink-3 m-0 text-[12px]">
          Undo works for 5 minutes; after that it can be reversed as a new move.
        </p>
      )}
    </div>
  )
}

/**
 * Board 210 · Link, move and merge (S31-T04): Move email · Merge · Split, each with a preview of every consequence
 * before its one primary, and an Undo toast that counts down from the server's window.
 */
export default function LinkMoveMerge({
  page,
  tab,
  messageId,
}: {
  page: LinkPage
  tab: Tab
  messageId: string | null
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [message, setMessage] = useState<string | null>(messageId ?? page.messages[0]?.id ?? null)
  const [targetRef, setTargetRef] = useState('')
  const [target, setTarget] = useState<Picked | null>(null)
  const [keep, setKeep] = useState<'this' | 'other'>('this')
  const [split, setSplit] = useState<string[]>([])
  const [preview, setPreview] = useState<OperationPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const operation = (): OperationInput | null => {
    if (tab === 'move')
      return message && target
        ? {
            kind: 'move_message',
            messageId: message,
            fromEnquiryId: page.id,
            toEnquiryId: target.id,
          }
        : null
    if (tab === 'merge')
      return target
        ? keep === 'this'
          ? { kind: 'merge_enquiries', survivorId: page.id, mergedId: target.id }
          : { kind: 'merge_enquiries', survivorId: target.id, mergedId: page.id }
        : null
    return split.length ? { kind: 'split_enquiry', enquiryId: page.id, lineIds: split } : null
  }
  const op = operation()
  const opKey = JSON.stringify(op)

  useEffect(() => {
    if (!op) return
    let live = true
    void previewOperation(op).then((r) => {
      if (!live) return
      if (r.success) {
        setPreview(r.data)
        setError(null)
      } else {
        setPreview(null)
        setError(r.error)
      }
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opKey])

  const find = () =>
    start(async () => {
      const r = await pickEnquiry(targetRef)
      if (!r.success) setError(r.error)
      else if (!r.data) setError('No open enquiry has that reference.')
      else if (r.data.id === page.id) setError('Choose another enquiry.')
      else {
        setTarget(r.data)
        setError(null)
      }
    })

  const apply = () =>
    start(async () => {
      if (!op) return
      const r = await applyOperationAction({
        operation: op,
        requestKey: `${opKey}:${Date.now()}`.slice(0, 80),
      })
      if (!r.success) {
        setError(r.error)
        return
      }
      const until = new Date(r.data.undoUntil).getTime()
      const label =
        tab === 'move'
          ? `Moved to ${target?.ref}`
          : tab === 'merge'
            ? 'Merged'
            : `Split into ${r.data.newEnquiryRef}`
      toast({
        kind: 'success',
        title: `${label} · logged`,
        undo: {
          remainingMs: Math.max(0, until - Date.now()),
          onUndo: async () => {
            const u = await undoOperationAction({ id: r.data.operationId })
            router.refresh()
            return u
          },
        },
      })
      setPreview(null)
      setTarget(null)
      setSplit([])
      if (tab === 'merge' && keep === 'other' && target)
        router.push(`/enquiries/${target.ref}` as Route)
      else router.refresh()
    })

  const primary = tab === 'move' ? 'Move' : tab === 'merge' ? 'Merge' : 'Split'
  const canApply = !!op && !!preview && preview.blocks.length === 0 && !pending

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-4" data-built="link-move-merge">
      <div className="flex flex-col gap-4">
        <Segmented
          aria-label="Link, move or merge"
          value={tab}
          options={[
            { value: 'move', label: 'Move email' },
            { value: 'merge', label: 'Merge' },
            { value: 'split', label: 'Split' },
          ]}
          hrefFor={(v) => `/enquiries/${page.ref}/link?tab=${v}`}
        />
        {tab === 'move' ? (
          <Card title="Email" titleAs="h2">
            {page.messages.length === 0 ? (
              <p className="text-io-ink-3 m-0 text-[13px]">No email is linked to {page.ref}.</p>
            ) : (
              <select
                aria-label="Email to move"
                className={FIELD}
                value={message ?? ''}
                onChange={(e) => setMessage(e.currentTarget.value)}
              >
                {page.messages.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.subject} · {m.from} · {m.date}
                  </option>
                ))}
              </select>
            )}
            <p className="text-io-ink-3 m-0 mt-2 text-[12px]">
              Now on {page.ref}
              {page.clientName ? ` (${page.clientName})` : ''}
            </p>
          </Card>
        ) : null}
        {tab === 'split' ? (
          <Card
            title="Lines that go to the new enquiry"
            titleAs="h2"
            text="The client sent two jobs in one email."
          >
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[13px]">
              {page.lines.map((l) => (
                <li key={l.id}>
                  <Checkbox
                    label={`${l.no}. ${l.description} × ${Number(l.qty)}`}
                    checked={split.includes(l.id)}
                    onChange={(e) =>
                      setSplit((s) =>
                        e.currentTarget.checked ? [...s, l.id] : s.filter((x) => x !== l.id)
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <Card title={tab === 'move' ? 'Move to' : 'Merge with'} titleAs="h2">
            <div className="flex items-center gap-2">
              <input
                aria-label="Enquiry reference"
                placeholder="ENQ-2026-0001"
                value={targetRef}
                onChange={(e) => setTargetRef(e.currentTarget.value)}
                className={`${FIELD} w-[220px]`}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={find}
                disabled={pending || targetRef.trim().length < 5}
              >
                Find
              </Button>
              {target ? (
                <span className="text-io-ink text-[13px]">
                  {target.ref}
                  {target.clientName ? ` · ${target.clientName}` : ''}
                </span>
              ) : null}
            </div>
            {tab === 'merge' && target ? (
              <div className="mt-3">
                <Segmented
                  aria-label="Which survives"
                  value={keep}
                  options={[
                    { value: 'this', label: `Keep ${page.ref}` },
                    { value: 'other', label: `Keep ${target.ref}` },
                  ]}
                  onValueChange={(v) => setKeep(v)}
                />
              </div>
            ) : null}
          </Card>
        )}
        {error ? (
          <p role="alert" className="text-io-bad m-0 text-[13px]">
            {error}
          </p>
        ) : null}
        <div>
          <Button variant="primary" disabled={!canApply} onClick={apply}>
            {primary}
          </Button>
        </div>
      </div>
      <Card title="Preview" titleAs="h2">
        {preview ? (
          <PreviewList p={preview} />
        ) : (
          <p className="text-io-ink-3 m-0 text-[13px]">
            Choose what to do; every consequence shows here first.
          </p>
        )}
      </Card>
    </div>
  )
}
