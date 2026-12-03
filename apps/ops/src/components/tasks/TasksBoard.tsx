'use client'

import { Card } from '@indus/ops-ui/card'
import { Button, Checkbox, Toggle } from '@indus/ops-ui/controls'
import { WeekCalendar, type WeekItem } from '@indus/ops-ui/timeline'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  rescheduleTaskAction,
  setTasksAutoAction,
  setTaskStatusAction,
} from '../../app/(console)/tasks/actions/tasks'
import type { TasksPage } from '../../data/tasks'

const DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
})
const WHEN = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const DAY_KEY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dubai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function chip(due: string | null, now: string): { text: string; tone: string } | null {
  if (!due) return null
  const d = new Date(due)
  if (DAY_KEY.format(d) === DAY_KEY.format(new Date(now)))
    return d.getTime() < new Date(now).getTime()
      ? { text: 'Late', tone: 'bg-io-bad-tint text-io-bad' }
      : { text: 'Today', tone: 'bg-io-accent-tint text-io-accent' }
  if (d.getTime() < new Date(now).getTime())
    return { text: 'Late', tone: 'bg-io-bad-tint text-io-bad' }
  return { text: DATE.format(d), tone: 'bg-io-fill text-io-ink-2' }
}

/**
 * Board 56's body: the week (or day) calendar, "My tasks" with a checkbox to finish each, and "Created
 * automatically" with the three tasks.auto toggles (the Owner changes them; the Helper reads them).
 */
export default function TasksBoard({
  page,
  dayIndex,
}: {
  page: TasksPage
  dayIndex: number | null
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [auto, setAuto] = useState(page.auto)

  const items: WeekItem[] = page.week.items.map((i) => ({
    id: i.id,
    title: i.title,
    sub: i.sub,
    at: i.at,
    durationMinutes: i.durationMinutes,
    tone: i.tone,
    movable: i.movable,
    done: i.done,
    late: i.late,
    href: i.href,
  }))

  const reschedule = (id: string, day: number, slot: number) =>
    start(async () => {
      const item = page.week.items.find((i) => i.id === id)
      if (!item) return
      const r = await rescheduleTaskAction({
        id,
        monday: page.week.monday,
        day,
        slot,
        durationMinutes: item.durationMinutes,
        expectedDueAt: item.at,
      })
      if (!r.success) setError(r.error)
      else setError(null)
      router.refresh()
    })

  const setStatus = (id: string, done: boolean) =>
    start(async () => {
      const r = await setTaskStatusAction({ id, status: done ? 'done' : 'open' })
      if (!r.success) setError(r.error)
      router.refresh()
    })

  const cancel = (id: string) =>
    start(async () => {
      const r = await setTaskStatusAction({ id, status: 'cancelled' })
      if (!r.success) setError(r.error)
      router.refresh()
    })

  const toggleAuto = (key: keyof TasksPage['auto']['value'], on: boolean) =>
    start(async () => {
      const value = { ...auto.value, [key]: on }
      const r = await setTasksAutoAction({ value, expectedVersion: auto.version })
      if (r.success) setAuto({ ...auto, value, version: r.data.version })
      else setError(r.error)
    })

  return (
    <div className="grid grid-cols-[1fr_320px] gap-4" data-built="tasks">
      <div className="flex min-w-0 flex-col gap-2">
        {error ? (
          <p role="alert" className="text-io-bad m-0 text-[13px]">
            {error}
          </p>
        ) : null}
        <WeekCalendar
          monday={page.week.monday}
          items={items}
          now={page.now}
          days={dayIndex ?? 'week'}
          {...(pending ? {} : { onReschedule: reschedule })}
          onOpen={(i) => router.push(i.href as Route)}
        />
      </div>
      <div className="flex flex-col gap-4">
        {page.selected ? (
          <Card title={page.selected.title} titleAs="h2">
            <div className="flex flex-col gap-2 text-[13px]" data-selected-task={page.selected.id}>
              <p className="text-io-ink-3 m-0 text-[12px]">
                {[
                  page.selected.ref,
                  page.selected.dueAt ? WHEN.format(new Date(page.selected.dueAt)) : 'No due time',
                  page.selected.assignee,
                  page.selected.status === 'open'
                    ? null
                    : page.selected.status === 'done'
                      ? 'Done'
                      : 'Cancelled',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {page.selected.notes ? (
                <p className="text-io-ink-2 m-0">{page.selected.notes}</p>
              ) : null}
              <span className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => setStatus(page.selected!.id, page.selected!.status !== 'done')}
                >
                  {page.selected.status === 'done' ? 'Reopen' : 'Mark done'}
                </Button>
                {page.selected.status === 'open' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => cancel(page.selected!.id)}
                  >
                    Cancel task
                  </Button>
                ) : null}
              </span>
            </div>
          </Card>
        ) : null}
        <Card title={`My tasks · ${page.person.name}`} titleAs="h2">
          <p className="text-io-ink-3 m-0 mb-2 text-[12px]">{page.week.openCount} open</p>
          {page.week.mine.length === 0 ? (
            <p className="text-io-ink-3 m-0 text-[12.5px]">Nothing on your list.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {page.week.mine.map((t) => {
                const c = t.done ? null : chip(t.dueAt, page.now)
                return (
                  <li key={t.id} className="flex items-start gap-2 text-[13px]">
                    <Checkbox
                      aria-label={`Done: ${t.title}`}
                      checked={t.done}
                      disabled={pending}
                      onChange={(e) => setStatus(t.id, e.currentTarget.checked)}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <Link
                        href={`/tasks?task=${t.id}` as Route}
                        className={
                          t.done
                            ? 'text-io-ink-3 io-focus rounded-io-tag line-through'
                            : 'text-io-ink io-focus rounded-io-tag'
                        }
                      >
                        {t.title}
                      </Link>
                      {t.sub ? <span className="text-io-ink-3 text-[11.5px]">{t.sub}</span> : null}
                    </span>
                    {c ? (
                      <span className={`rounded-io-pill px-2 text-[11px] font-medium ${c.tone}`}>
                        {c.text}
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
        <Card title="Created automatically" titleAs="h2">
          <div className="flex flex-col gap-3">
            <Toggle
              label="Supplier chase by phone"
              sub="After the last email chaser"
              checked={auto.value.supplierChase}
              disabled={!auto.canEdit || pending}
              onCheckedChange={(on) => toggleAuto('supplierChase', on)}
            />
            <Toggle
              label="Call-back from website"
              sub="At the time promised to the visitor"
              checked={auto.value.callback}
              disabled={!auto.canEdit || pending}
              onCheckedChange={(on) => toggleAuto('callback', on)}
            />
            <Toggle
              label="Payment follow-up call"
              sub="After the last payment reminder"
              checked={auto.value.paymentFollowUp}
              disabled={!auto.canEdit || pending}
              onCheckedChange={(on) => toggleAuto('paymentFollowUp', on)}
            />
            {!auto.canEdit ? (
              <p className="text-io-ink-3 m-0 text-[12px]">The Owner changes these.</p>
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  )
}
