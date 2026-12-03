import { Check, ProgressBar } from '@indus/ops-ui/status'
import type { ImportProgressData } from '../../data/history-import'

/** Board 117 · Stages: done ✓ with its count, the running one with a bar, the rest queued. */
const n = (v: number) => v.toLocaleString('en-US')

export default function StageList({ stages }: { stages: ImportProgressData['stages'] }) {
  return (
    <section
      aria-label="Stages"
      className="border-io-line bg-io-card rounded-io-card border px-4.5 py-4"
    >
      <p className="io-eyebrow m-0 mb-2">Stages</p>
      <ol className="m-0 flex list-none flex-col p-0">
        {stages.map((s) => {
          const counts = s.total
            ? `${n(s.done)} / ${n(s.total)}${s.key === 'finding_companies' ? ' threads' : ''}`
            : s.done
              ? n(s.done)
              : ''
          const right =
            s.status === 'done'
              ? counts
              : s.status === 'running'
                ? counts
                : s.status === 'paused'
                  ? `Waiting${s.key === 'matching_zoho' ? ' · Reconnect Zoho' : ''}`
                  : s.status === 'failed'
                    ? 'Stopped'
                    : `queued${s.note ? ` · ${s.note}` : ''}`
          return (
            <li
              key={s.key}
              className="border-io-line flex flex-col gap-2 border-t py-3.5 first:border-t-0"
            >
              <div className="flex items-center gap-3">
                <Check
                  mark={
                    s.status === 'done'
                      ? 'ok'
                      : s.status === 'running'
                        ? 'run'
                        : s.status === 'failed'
                          ? 'bad'
                          : s.status === 'paused'
                            ? 'warn'
                            : 'todo'
                  }
                  label={
                    s.status === 'done'
                      ? 'Done'
                      : s.status === 'running'
                        ? 'Running'
                        : s.status === 'failed'
                          ? 'Stopped'
                          : s.status === 'paused'
                            ? 'Waiting'
                            : 'Queued'
                  }
                />
                <span className="text-io-ink flex-1 text-[13px]">{s.label}</span>
                <span className="text-io-ink-2 text-[12.5px] tabular-nums">{right}</span>
              </div>
              {s.status === 'running' && s.total ? (
                <ProgressBar
                  value={Math.min(s.done, s.total)}
                  total={s.total}
                  className="ml-8 max-w-[460px]"
                />
              ) : null}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
