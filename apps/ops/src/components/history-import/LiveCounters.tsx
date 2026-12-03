import type { ImportProgressData } from '../../data/history-import'

/** Board 117 · what has been found so far, as five serif numerals. */
export default function LiveCounters({ c }: { c: ImportProgressData['counters'] }) {
  const items: Array<[number, string]> = [
    [c.clients, 'clients found'],
    [c.suppliers, 'suppliers found'],
    [c.enquiries, 'enquiries'],
    [c.quotations, 'quotations'],
    [c.prices, 'prices'],
  ]
  return (
    <section aria-label="Found so far" className="grid grid-cols-5 gap-3">
      {items.map(([v, label]) => (
        <div
          key={label}
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-1 border px-4.5 py-4"
        >
          <span className="io-display text-io-ink text-[34px] leading-none tabular-nums">
            {v.toLocaleString('en-US')}
          </span>
          <span className="text-io-ink-2 text-[12.5px]">{label}</span>
        </div>
      ))}
    </section>
  )
}
