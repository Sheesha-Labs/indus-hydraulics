import type { Route } from 'next'
import Link from 'next/link'
import type { AwaitingArea } from '../../data/settings-home'
import ConfirmSignoffButton from './ConfirmSignoffButton'

/**
 * Settings home "Awaiting your sign-off · n" (ADR-28): every default the Owner has not confirmed, by area; each
 * links to its field and can be confirmed in place.
 */
export default function SignoffList({
  areas,
  total,
}: {
  areas: readonly AwaitingArea[]
  total: number
}) {
  if (!total) return null
  return (
    <section
      data-part="awaiting-signoff"
      aria-labelledby="awaiting-title"
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
    >
      <h2 id="awaiting-title" className="io-eyebrow m-0 font-normal">
        Awaiting your sign-off · {total}
      </h2>
      <p className="text-io-ink-3 m-0 text-[12.5px]">
        Values shipped as defaults. Each one is in use; confirm it here or change it where it lives.
      </p>
      {areas.map((a) => (
        <div key={a.area} className="border-io-line flex flex-col gap-1 border-t pt-3">
          <h3 className="m-0 text-[13px] font-medium">
            {a.area} <span className="text-io-ink-3 font-normal tabular-nums">· {a.count}</span>
          </h3>
          <ul className="m-0 flex list-none flex-col p-0">
            {a.items.map((i) => (
              <li
                key={`${i.sourceTable}:${i.rowKey}`}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-3 py-1.5 text-[12.5px]"
              >
                <Link
                  href={i.href as Route}
                  className="io-focus rounded-io-tag text-io-accent hover:underline"
                >
                  {i.label}
                </Link>
                <span className="text-io-ink-2 truncate">{i.value ?? ''}</span>
                <ConfirmSignoffButton
                  sourceTable={i.sourceTable}
                  rowKey={i.rowKey}
                  label={i.label}
                />
              </li>
            ))}
          </ul>
          {a.count > a.items.length ? (
            <Link
              href={a.items[0]!.href as Route}
              className="io-focus rounded-io-tag text-io-ink-3 text-[12px] hover:underline"
            >
              and {a.count - a.items.length} more
            </Link>
          ) : null}
        </div>
      ))}
    </section>
  )
}
