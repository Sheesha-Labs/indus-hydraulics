'use client'

import { Button } from '@indus/ops-ui/controls'
import { Modal, useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  createTqAction,
  recordTqAnswerAction,
} from '../../app/(console)/enquiries/[ref]/tender/actions/queries'

const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field w-full border px-3 py-2 text-[13px]'

/** "New TQ": ours (the Assistant drafts the buyer's text) or one the buyer raised. */
export function NewTqDialog({
  enquiryRef,
  lines,
}: {
  enquiryRef: string
  lines: ReadonlyArray<{ id: string; no: number; description: string }>
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [origin, setOrigin] = useState<'ours' | 'buyer'>('ours')
  const [lineId, setLineId] = useState('')
  const [question, setQuestion] = useState('')
  const [pending, start] = useTransition()
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        New TQ
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="New technical query"
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={pending}
              disabled={pending || question.trim().length < 5}
              onClick={() =>
                start(async () => {
                  const r = await createTqAction({
                    enquiryRef,
                    origin,
                    lineId: lineId || null,
                    question,
                  })
                  if (!r.success) toast({ kind: 'error', title: r.error })
                  else {
                    toast({ kind: 'success', title: `${r.data.ref} raised` })
                    setOpen(false)
                    setQuestion('')
                    router.refresh()
                  }
                })
              }
            >
              Raise TQ
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Raised by</span>
            <select
              className={field}
              value={origin}
              onChange={(e) => setOrigin(e.target.value as 'ours' | 'buyer')}
            >
              <option value="ours">Us (the Assistant drafts the buyer’s text)</option>
              <option value="buyer">The buyer</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Line</span>
            <select className={field} value={lineId} onChange={(e) => setLineId(e.target.value)}>
              <option value="">Not on one line</option>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  Line {l.no} · {l.description.slice(0, 60)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">Question</span>
            <textarea
              className={field}
              rows={4}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
        </div>
      </Modal>
    </>
  )
}

/** "Record answer": the buyer's answer and what it changes (spec, equivalents, quantity as an addendum, nothing). */
export function RecordAnswerDialog({
  enquiryRef,
  tqId,
  tqRef,
  version,
  onLine,
}: {
  enquiryRef: string
  tqId: string
  tqRef: string
  version: number
  onLine: boolean
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState('')
  const [effect, setEffect] = useState<'none' | 'spec' | 'equivalents' | 'quantity'>('none')
  const [value, setValue] = useState('')
  const [pending, start] = useTransition()
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Record answer
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={`Answer to ${tqRef}`}
        note="A spec change goes to every supplier on the line as an RFQ update for you to approve."
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={pending}
              disabled={pending || answer.trim().length < 2}
              onClick={() =>
                start(async () => {
                  const r = await recordTqAnswerAction({
                    enquiryRef,
                    tqId,
                    version,
                    answer,
                    effect,
                    value: value.trim() || null,
                  })
                  if (!r.success) toast({ kind: 'error', title: r.error })
                  else {
                    toast({
                      kind: 'success',
                      title: r.data.relayed
                        ? 'Answer recorded; RFQ updates wait in Review'
                        : 'Answer recorded',
                    })
                    setOpen(false)
                    router.refresh()
                  }
                })
              }
            >
              Save answer
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">The buyer’s answer</span>
            <textarea
              className={field}
              rows={3}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[12px]">
            <span className="text-io-ink-2 font-medium">What it changes</span>
            <select
              className={field}
              value={effect}
              onChange={(e) => setEffect(e.target.value as typeof effect)}
              disabled={!onLine}
            >
              <option value="none">Nothing on the lines</option>
              <option value="spec">The line’s spec</option>
              <option value="equivalents">Equivalents allowed on the line</option>
              <option value="quantity">The quantity (recorded as an addendum)</option>
            </select>
          </label>
          {effect === 'spec' || effect === 'quantity' ? (
            <label className="flex flex-col gap-1.5 text-[12px]">
              <span className="text-io-ink-2 font-medium">
                {effect === 'spec' ? 'New spec' : 'New quantity'}
              </span>
              <input className={field} value={value} onChange={(e) => setValue(e.target.value)} />
            </label>
          ) : null}
        </div>
      </Modal>
    </>
  )
}
