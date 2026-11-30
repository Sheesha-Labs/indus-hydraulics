import type { Route } from 'next'
import Link from 'next/link'
import type { CardEmail } from '../../../data/proposal-mapper'

/**
 * Board 108 · the rail beside the relay card: the suppliers' own emails (purchase@, internal — the asked words
 * highlighted) and every question open on the enquiry, this card's included.
 */
function Highlighted({ text, mark }: { text: string; mark: string }) {
  const i = mark ? text.toLowerCase().indexOf(mark.toLowerCase()) : -1
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-io-warn-tint text-io-ink rounded-io-tag px-0.5">
        {text.slice(i, i + mark.length)}
      </mark>
      {text.slice(i + mark.length)}
    </>
  )
}

export default function RelaySourcesPanel({ relay }: { relay: NonNullable<CardEmail['relay']> }) {
  return (
    <div data-built="review-relay-panel" className="flex flex-col gap-4">
      <h2 className="io-eyebrow m-0">Source emails · purchase@ · internal</h2>
      {relay.sources.map((s, i) => (
        <section
          key={i}
          aria-label={`From ${s.who}`}
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-1.5 border px-4 py-3.5"
        >
          <p className="text-io-ink-3 m-0 text-[12px]">
            {s.who} · {s.at}
          </p>
          <p className="text-io-ink m-0 text-[13px] leading-[1.5]">
            {s.subject ? `${s.subject} — ` : ''}
            <Highlighted text={s.text.slice(0, 420)} mark={s.highlight} />
          </p>
          {s.threadId ? (
            <Link
              href={`/mail/all/${s.threadId}` as Route}
              className="text-io-accent hover:text-io-accent-hover io-focus rounded-io-tag self-start text-[12px]"
            >
              Thread
            </Link>
          ) : null}
        </section>
      ))}
      <section
        aria-label="Open questions on this enquiry"
        className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-4 py-3.5"
      >
        <h2 className="io-eyebrow m-0">Open questions on this enquiry</h2>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {relay.open.map((o) => (
            <li key={o.label} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="text-io-ink truncate">{o.label}</span>
              <span
                className={`${o.state === 'This card' ? 'bg-io-accent-tint text-io-accent' : o.state.startsWith('Answered') ? 'bg-io-ok-tint text-io-ok' : 'bg-io-warn-tint text-io-warn'} rounded-io-pill flex-none px-2 py-0.5 text-[12px]`}
              >
                {o.state}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
