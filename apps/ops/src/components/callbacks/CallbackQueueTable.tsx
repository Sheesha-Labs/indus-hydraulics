import type { Route } from 'next'
import Link from 'next/link'
import type { CallbackRow } from '../../data/callbacks'
import CallButton from './CallButton'
import PromiseChip from './PromiseChip'

/**
 * Board 234's table: name (+ company), phone, category · page, requested, the promise and Call. An overdue row
 * is in the bad tone; the selected row is marked. A row opens its call-back on the right (`?item=`).
 */
export default function CallbackQueueTable({
  rows,
  selectedId,
  hrefFor,
}: {
  rows: readonly CallbackRow[]
  selectedId: string | null
  hrefFor: (id: string) => string
}) {
  return (
    <div className="bg-io-card border-io-line rounded-io-card overflow-hidden border">
      <table className="w-full border-collapse text-[13px]">
        <caption className="sr-only">Call-back requests</caption>
        <thead>
          <tr className="border-io-line border-b">
            {['Name', 'Phone', 'Category · page', 'Requested', 'Promise', ''].map((h) => (
              <th
                key={h || 'action'}
                scope="col"
                className="io-eyebrow px-4 py-3 text-left font-normal"
              >
                {h ? h : <span className="sr-only">Action</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              data-tone={r.overdue ? 'bad' : undefined}
              aria-selected={r.id === selectedId}
              className={`border-io-line border-b last:border-b-0 ${r.overdue ? 'bg-io-bad-tint' : ''}`}
            >
              <td className="px-4 py-3">
                <Link
                  href={hrefFor(r.id) as Route}
                  className="io-focus rounded-io-tag hover:underline"
                >
                  {r.name}
                  {r.company ? ` · ${r.company}` : ''}
                </Link>
              </td>
              <td className="px-4 py-3">
                <a
                  href={`tel:${r.phone}`}
                  className="text-io-accent io-focus rounded-io-tag tabular-nums"
                >
                  {r.phone}
                </a>
              </td>
              <td className="px-4 py-3">
                <span className="block">{r.category}</span>
                <span className="text-io-ink-2 block text-[12px]">{r.pagePath}</span>
              </td>
              <td className="text-io-ink-2 px-4 py-3 tabular-nums">{r.requested}</td>
              <td className="px-4 py-3">
                <PromiseChip promise={r.promise} />
              </td>
              <td className="px-4 py-3 text-right">
                {r.open ? <CallButton id={r.id} phone={r.phone} name={r.name} /> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 ? (
        <p className="text-io-ink-3 m-0 px-4 py-4 text-[12.5px]">No call-backs here.</p>
      ) : null}
    </div>
  )
}
