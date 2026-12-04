import type { Route } from 'next'
import Link from 'next/link'
import type { TasksPage } from '../../data/tasks'

const WHEN = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** Board 56's List view: the week's items as a table, soonest first. */
export default function TasksList({ page }: { page: TasksPage }) {
  const rows = [...page.week.items].sort((a, b) => a.at.localeCompare(b.at))
  return (
    <div
      data-built="tasks"
      className="border-io-line rounded-io-card bg-io-card overflow-hidden border"
    >
      {rows.length === 0 ? (
        <p className="text-io-ink-3 m-0 p-4 text-[13px]">Nothing this week.</p>
      ) : (
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-io-line border-b">
              {['When', 'What', 'Record', 'State'].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="text-io-ink-3 px-3 py-2 text-left text-[11px] font-medium tracking-[0.06em] uppercase"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-io-line border-b last:border-b-0">
                <td className="text-io-ink-2 px-3 py-2 whitespace-nowrap">
                  {WHEN.format(new Date(r.at))}
                </td>
                <td className="px-3 py-2">
                  <Link
                    href={r.href as Route}
                    className="io-focus rounded-io-tag text-io-ink hover:underline"
                  >
                    {r.title}
                  </Link>
                </td>
                <td className="text-io-ink-3 px-3 py-2">{r.sub ?? ''}</td>
                <td className="text-io-ink-3 px-3 py-2">
                  {r.done ? 'Done' : r.late ? 'Late' : r.movable ? 'Open' : 'Scheduled'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
