/** Board 230's fact card: label left, value right, in a bordered panel. */
export default function ClientFacts({
  facts,
}: {
  facts: readonly { label: string; value: string }[]
}) {
  if (!facts.length) return null
  return (
    <dl
      data-part="client-facts"
      className="border-io-line rounded-io-card m-0 flex flex-col gap-2 border px-4 py-3.5 text-[14px] tabular-nums"
    >
      {facts.map((f, i) => (
        <div
          key={`${f.label}-${i}`}
          className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5"
        >
          <dt className="text-io-ink-2">{f.label}</dt>
          <dd className="m-0 text-right">{f.value}</dd>
        </div>
      ))}
    </dl>
  )
}
