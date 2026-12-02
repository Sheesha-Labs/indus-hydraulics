import type { IntakeMonitorCard as Card } from '../../../data/intake-monitor'

/** Board 235's dark-run evidence (S19-T06): per day, written by the website vs recorded by Operations. */
export default function IntakeMonitorCard({ card }: { card: Card }) {
  return (
    <section
      aria-label="Dark run"
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="io-eyebrow m-0">Dark run · last 7 days</h2>
        <p className="text-io-ink-2 m-0 text-[12.5px] tabular-nums">
          {card.totals.written} written · {card.totals.recorded} recorded · {card.totals.waiting}{' '}
          waiting
        </p>
      </div>
      {card.days.length ? (
        <table className="w-full border-collapse text-[12.5px]">
          <caption className="sr-only">Website submissions per day</caption>
          <thead>
            <tr className="border-io-line border-b">
              {[
                'Day',
                'Written by the website',
                'Recorded by Operations',
                'Waiting',
                'Slowest',
              ].map((h) => (
                <th key={h} scope="col" className="io-eyebrow py-2 pr-4 text-left font-normal">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {card.days.map((d) => (
              <tr key={d.day} className="border-io-line border-b last:border-b-0">
                <td className="py-2 pr-4">{d.label}</td>
                <td className="py-2 pr-4 tabular-nums">{d.written}</td>
                <td
                  className={`py-2 pr-4 tabular-nums ${d.recorded < d.written ? 'text-io-bad' : ''}`}
                >
                  {d.recorded}
                </td>
                <td className="py-2 pr-4 tabular-nums">{d.waiting}</td>
                <td className="py-2 pr-4 tabular-nums">{d.slowest}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-io-ink-3 m-0 text-[12.5px]">
          Nothing written yet. The website writes to Operations once the route is both.
        </p>
      )}
    </section>
  )
}
