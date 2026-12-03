'use client'

import { Button } from '@indus/ops-ui/controls'
import { Modal } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { createTaskAction } from '../../app/(console)/tasks/actions/tasks'

const FIELD =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field text-io-ink h-9 border px-2 text-[13px]'

/** Board 56's one primary: "New task" (title, enquiry, due, duration, assignee, notes). */
export default function NewTask({
  people,
  meId,
}: {
  people: Array<{ id: string; name: string }>
  meId: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const submit = (form: HTMLFormElement) =>
    start(async () => {
      const f = new FormData(form)
      const due = String(f.get('due') ?? '')
      const ref = String(f.get('enquiry') ?? '').trim()
      const r = await createTaskAction({
        title: String(f.get('title') ?? ''),
        kind: 'general',
        dueAt: due ? new Date(`${due}:00+04:00`).toISOString() : null,
        durationMinutes: Number(f.get('duration') ?? 30),
        assigneeId: String(f.get('assignee') ?? meId) || meId,
        notes: String(f.get('notes') ?? '').trim() || null,
        enquiryRef: ref || null,
      })
      if (r.success) {
        setOpen(false)
        setError(null)
        router.refresh()
      } else setError(r.fieldErrors ? (Object.values(r.fieldErrors)[0] ?? r.error) : r.error)
    })

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="New task"
      trigger={<Button variant="primary">New task</Button>}
      actions={
        <>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="new-task" disabled={pending}>
            Add task
          </Button>
        </>
      }
    >
      <form
        id="new-task"
        className="flex flex-col gap-3 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault()
          submit(e.currentTarget)
        }}
      >
        <label className="flex flex-col gap-1">
          Title
          <input name="title" required maxLength={200} className={FIELD} />
        </label>
        <label className="flex flex-col gap-1">
          Enquiry (optional)
          <input name="enquiry" placeholder="ENQ-2026-0001" className={FIELD} />
        </label>
        <div className="flex gap-3">
          <label className="flex flex-1 flex-col gap-1">
            Due (Dubai time)
            <input name="due" type="datetime-local" className={FIELD} />
          </label>
          <label className="flex flex-col gap-1">
            Duration
            <select name="duration" defaultValue="30" className={FIELD}>
              {[15, 30, 60, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} min` : `${m / 60} h`}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="flex flex-col gap-1">
          Assignee
          <select name="assignee" defaultValue={meId} className={FIELD}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Notes
          <textarea
            name="notes"
            rows={3}
            maxLength={2000}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field text-io-ink border p-2 text-[13px]"
          />
        </label>
        {error ? (
          <p role="alert" className="text-io-bad m-0">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  )
}
