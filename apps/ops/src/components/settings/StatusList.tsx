import { Check } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import type { StatusLine } from '../../server/settings/status'

/** Board 212: one card per section with its status line; a warn mark when it needs attention. */
export default function StatusList({ lines }: { lines: readonly StatusLine[] }) {
  return (
    <ul data-part="settings-status" className="m-0 grid list-none grid-cols-3 gap-4 p-0">
      {lines.map((l) => (
        <li key={l.key}>
          <Link
            href={l.href as Route}
            className="io-focus rounded-io-card border-io-line bg-io-card hover:border-io-line-2 flex h-full flex-col gap-2 border px-[18px] py-4"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-[15px] font-medium">{l.title}</span>
              <Check mark={l.mark} label={l.mark === 'ok' ? 'All set' : 'Needs attention'} />
            </span>
            <span className="text-io-ink-2 text-[12.5px] leading-[1.5]">{l.text}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
