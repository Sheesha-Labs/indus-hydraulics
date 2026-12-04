import { Card } from '@indus/ops-ui/card'
import type { BackupLine } from '../../data/backups'

const LABEL: Record<BackupLine['kind'], string> = {
  storage_weekly: 'Last storage backup',
  db_monthly: 'Last database dump',
  restore_drill: 'Last restore drill',
}

function size(bytes: number | null): string {
  if (bytes == null) return ''
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  return `${Math.round(bytes / 1e3)} KB`
}

function summary(l: BackupLine): string {
  if (!l.at) return 'Not yet'
  const state = l.status === 'failed' ? 'failed' : l.status === 'running' ? 'running' : null
  if (l.kind === 'storage_weekly')
    return [l.at, `${l.objects ?? 0} new objects`, size(l.bytes), state].filter(Boolean).join(' · ')
  if (l.kind === 'db_monthly')
    return [l.at, 'encrypted', 'off-project', state].filter(Boolean).join(' · ')
  return [l.at, l.status === 'succeeded' ? 'passed' : (state ?? 'failed')].join(' · ')
}

/**
 * Board 217 · Backups (S37-T04): the weekly storage copy, the monthly encrypted dump and the restore drill, each
 * with when it last ran and when the next is due. Read-only for both roles; the runbook link is the Owner's.
 */
export default function BackupCard({ lines, isOwner }: { lines: BackupLine[]; isOwner: boolean }) {
  return (
    <Card title="Backups" titleAs="h2">
      <dl
        className="m-0 grid grid-cols-[180px_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]"
        data-built="backups"
      >
        {lines.map((l) => (
          <div key={l.kind} className="contents" data-part={`backup-${l.kind}`}>
            <dt className="text-io-ink-3">{LABEL[l.kind]}</dt>
            <dd className="m-0 flex flex-col gap-0.5">
              <span className={l.status === 'failed' ? 'text-io-bad' : 'text-io-ink'}>
                {summary(l)}
              </span>
              <span className="text-io-ink-3 text-[12px]">Next: {l.nextDue}</span>
            </dd>
          </div>
        ))}
      </dl>
      {isOwner ? (
        <p className="text-io-ink-3 m-0 mt-3 text-[12px]">
          Procedures: the backup and restore runbook (apps/ops/docs/backup-and-restore.md).
        </p>
      ) : null}
    </Card>
  )
}
