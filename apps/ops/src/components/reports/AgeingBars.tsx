import { AGEING_BUCKETS, type AgeingBucket } from '@indus/ops-core'
import { BarList, type ChartTone } from '@indus/ops-ui/chart'
import type { Route } from 'next'
import Link from 'next/link'

const TONE: Record<AgeingBucket, ChartTone> = {
  'Under 1 day': 'acc',
  '1–3 days': 'l',
  '4–7 days': 'warn',
  '8–14 days': 'bad',
  'Over 14 days': 'bad',
}

interface Props {
  counts: Readonly<Record<AgeingBucket, number>>
  rule: string
  /** The Owner gets the link to the report settings. */
  settingsHref: Route | null
}

/** Board 53 "Ageing": five buckets, then the rules the report applies, printed from settings. */
export default function AgeingBars({ counts, rule, settingsHref }: Props) {
  return (
    <section className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4">
      <BarList
        bare
        title="Ageing"
        labelWidth={150}
        data={AGEING_BUCKETS.map((b) => ({
          key: b,
          label: b,
          value: counts[b],
          display: String(counts[b]),
          tone: TONE[b],
        }))}
      />
      <div className="border-io-line flex flex-col gap-1.5 border-t pt-3">
        <span className="io-eyebrow">Rules</span>
        <p data-part="rules" className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
          {rule}
        </p>
        {settingsHref ? (
          <Link
            href={settingsHref}
            className="text-io-accent io-focus rounded-io-tag w-fit text-[12.5px]"
          >
            Change in Settings
          </Link>
        ) : null}
      </div>
    </section>
  )
}
