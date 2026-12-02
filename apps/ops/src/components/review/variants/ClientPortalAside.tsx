import type { Route } from 'next'
import Link from 'next/link'
import type { ClientPortalPreview } from '../../../data/proposal-mapper'

/**
 * The "PO arrives" and "Client reply" cards' aside (S18-T03, board 229 console side): what the client entered on
 * the online quotation, their message as they wrote it, and Open (the quotation with its PO; the PO check itself
 * is S22, board 69).
 */
export default function ClientPortalAside({ portal }: { portal: ClientPortalPreview }) {
  return (
    <div data-part="client-portal-aside" className="flex flex-col gap-2.5 text-[12.5px]">
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {portal.facts.map((f) => (
          <div key={f.label} className="contents">
            <dt className="text-io-ink-3">{f.label}</dt>
            <dd className="text-io-ink m-0 break-words">{f.value}</dd>
          </div>
        ))}
      </dl>
      {portal.message ? (
        <blockquote className="border-io-line text-io-ink-2 m-0 border-l-2 pl-2.5 whitespace-pre-line">
          {portal.message}
        </blockquote>
      ) : null}
      <Link
        href={portal.href as Route}
        className="text-io-accent hover:text-io-accent-hover io-focus self-start font-medium"
      >
        Open
      </Link>
    </div>
  )
}
