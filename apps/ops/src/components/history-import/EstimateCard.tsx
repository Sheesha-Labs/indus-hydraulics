/**
 * Board 116's estimate (C33): hours and dollars from the live counts, against the one-time budget. While the counts
 * load it says so; it never shows a fixed duration.
 */
export default function EstimateCard({
  hours,
  usd,
  budgetUsd,
  loading,
}: {
  hours: number | null
  usd: number | null
  budgetUsd: number
  loading: boolean
}) {
  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 })
  return (
    <section
      aria-label="Estimate"
      className="border-io-line bg-io-card rounded-io-card flex flex-col gap-2 border px-4.5 py-4"
    >
      <p className="io-eyebrow m-0">Estimate</p>
      <p className="text-io-ink m-0 text-[18px] font-medium" role="status">
        {loading || hours === null || usd === null
          ? 'Working out the time…'
          : hours === 0
            ? 'Nothing to read in this range'
            : `About ${hours} ${hours === 1 ? 'hour' : 'hours'} · USD ${fmt(usd)} of AI reading`}
      </p>
      <p className="text-io-ink-2 m-0 text-[12.5px]">
        Counts against a separate one-time budget (USD {fmt(budgetUsd)}), not the monthly cap.
      </p>
    </section>
  )
}
