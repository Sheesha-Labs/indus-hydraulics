import ProgressBar from '../status/ProgressBar'

/**
 * Board 223's long-job card (S36-T04): the job, its percent on the right, a bar, and "<done> of <total> <unit> ·
 * about 8 min left". Data only.
 */
export interface JobProgressCardProps {
  label: string
  percent: number | null
  line: string
}

export default function JobProgressCard({ label, percent, line }: JobProgressCardProps) {
  return (
    <div
      data-part="job-progress"
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-4 py-3"
    >
      <span className="flex items-center justify-between gap-2 text-[13px]">
        <span className="min-w-0 truncate font-medium">{label}</span>
        {percent !== null ? <span className="text-io-ink-2 tabular-nums">{percent}%</span> : null}
      </span>
      {percent !== null ? (
        <ProgressBar value={percent} total={100} valueText={`${percent}%`} />
      ) : null}
      <span className="text-io-ink-3 text-[12px] tabular-nums">{line}</span>
    </div>
  )
}
