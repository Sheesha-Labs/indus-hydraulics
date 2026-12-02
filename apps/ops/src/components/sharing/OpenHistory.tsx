import type { OpenSummary } from '../../data/sharing'

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Dubai',
})
const TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Dubai',
})
const fix = (s: string) => s.replace('Sept', 'Sep').replace(',', '')

/**
 * Board 232 Open history (C39): "Opened 3× · last 14 Nov 10:12 · downloaded PDF", then each open with its device
 * and city. A new device is said as such ("New device · Abu Dhabi"), never as "forwarded". No pixel is behind any
 * of it: these are server-side opens of the link.
 */
export default function OpenHistory({ open }: { open: OpenSummary }) {
  const summary = open.opens
    ? `Opened ${open.opens}×${open.lastOpenedAt ? ` · last ${fix(TIME.format(new Date(open.lastOpenedAt)))}` : ''}${open.downloaded ? ' · downloaded PDF' : ''}`
    : 'Not opened yet'
  return (
    <section
      aria-label="Open history"
      data-part="open-history"
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
    >
      <h2 className="io-eyebrow m-0">Open history</h2>
      <p className="text-io-ink m-0 text-[15px] font-medium">{summary}</p>
      {open.events.length ? (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {open.events.map((e) => (
            <li
              key={e.id}
              className="grid grid-cols-[64px_12px_1fr] items-baseline gap-x-2 text-[13px]"
            >
              <span className="text-io-ink-3 tabular-nums">{fix(DAY.format(new Date(e.at)))}</span>
              <span
                aria-hidden="true"
                className={
                  e.newDevice
                    ? 'bg-io-line-2 rounded-io-pill size-2'
                    : 'bg-io-accent rounded-io-pill size-2'
                }
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-io-ink">
                  {e.kind === 'downloaded_pdf' ? 'Downloaded PDF' : 'Opened'}
                </span>
                <span className="text-io-ink-3 text-[12.5px]">
                  {e.newDevice
                    ? `New device · ${e.place ?? e.device}`
                    : `${e.device}${e.place ? ` · ${e.place}` : ''}`}
                </span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  )
}
