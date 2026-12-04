import { localDateKey, weekDays } from '@indus/ops-core'
import { ButtonLink, Segmented } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { T10Gantt } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import NewTask from '../../../components/tasks/NewTask'
import TasksBoard from '../../../components/tasks/TasksBoard'
import TasksList from '../../../components/tasks/TasksList'
import { tasksPage, tasksParams } from '../../../data/tasks'
import { requireOpsUser } from '../../../lib/access'
import { signInFor } from '../../../lib/page-access'

const RANGE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * Board 56 · Tasks and calendar (T10, S30-T05): the person's week (Day · Week · List), "My tasks", and the tasks
 * the console creates by itself. One primary: New task. The Owner can look at the Helper's week
 * (?assignee=helper); the Helper lands on their own.
 */
export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/tasks'))
  const sp = tasksParams.parse(await searchParams)
  const page = await tasksPage(user, sp)
  const days = weekDays(page.week.monday)
  const todayIdx = days.indexOf(localDateKey(new Date(page.now), 'Asia/Dubai'))
  const href = (patch: { week?: string; view?: string; assignee?: string }) => {
    const p = new URLSearchParams()
    const week = patch.week ?? sp.week
    const view = patch.view ?? page.view
    const assignee = patch.assignee ?? sp.assignee
    if (week) p.set('week', week)
    if (view !== 'week') p.set('view', view)
    if (assignee && assignee !== 'me') p.set('assignee', assignee)
    const s = p.toString()
    return (s ? `/tasks?${s}` : '/tasks') as Route
  }
  const fmt = (d: string) => RANGE.format(new Date(`${d}T00:00:00Z`))
  const title = todayIdx >= 0 ? 'This week' : `${fmt(days[0]!)} – ${fmt(days[4]!)}`
  return (
    <T10Gantt
      header={
        <PageHeader
          crumb="Tasks"
          title={title}
          actions={
            <NewTask people={page.people.map((x) => ({ id: x.id, name: x.name }))} meId={user.id} />
          }
          filters={
            <div className="flex items-center gap-3">
              <Segmented
                aria-label="View"
                value={page.view}
                options={[
                  { value: 'day', label: 'Day' },
                  { value: 'week', label: 'Week' },
                  { value: 'list', label: 'List' },
                ]}
                hrefFor={(v) => href({ view: v })}
              />
              <ButtonLink href={href({ week: page.prev })} variant="ghost" size="sm">
                ← Previous
              </ButtonLink>
              <ButtonLink href={href({ week: page.next })} variant="ghost" size="sm">
                Next →
              </ButtonLink>
              {user.role === 'owner' ? (
                <Segmented
                  aria-label="Whose tasks"
                  value={sp.assignee === 'helper' ? 'helper' : 'me'}
                  options={[
                    { value: 'me', label: 'Mine' },
                    { value: 'helper', label: 'Helper' },
                  ]}
                  hrefFor={(v) => href({ assignee: v })}
                />
              ) : null}
            </div>
          }
        />
      }
    >
      {page.view === 'list' ? (
        <TasksList page={page} />
      ) : (
        <TasksBoard page={page} dayIndex={page.view === 'day' ? Math.max(0, todayIdx) : null} />
      )}
    </T10Gantt>
  )
}
