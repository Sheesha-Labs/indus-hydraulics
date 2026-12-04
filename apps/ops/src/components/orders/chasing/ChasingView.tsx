import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import { Gantt, type GanttRow } from '@indus/ops-ui/timeline'
import type { Tone } from '@indus/ops-ui/types'
import type { ChasingView as View } from '../../../server/orders/production'
import ChaseControls from './ChaseControls'

/**
 * Board 41 · Supplier chasing (S25-T01, T10): the four figures, a Gantt with one row per PO (plan, slip, today and the
 * latest ready date), the selected PO's chase log and what to record or send.
 */
const RISK: Record<string, { tone: Tone; label: string }> = {
  late: { tone: 'bad', label: 'Late' },
  at_risk: { tone: 'warn', label: 'At risk' },
  ahead: { tone: 'ok', label: 'Ahead' },
  on_track: { tone: 'ok', label: 'On track' },
}
const KIND: Record<string, string> = {
  acknowledged: 'Acknowledged',
  status_reply: 'Reply',
  chase_sent: 'Chase sent',
  new_ready_date: 'New ready date',
  escalated: 'Call task',
  photos_requested: 'Photos asked',
  note: 'Note',
}
const DAY = 86_400_000
const t = (d: string) => Date.parse(`${d}T00:00:00Z`)
const short = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

export default function ChasingView({
  v,
  selected,
  today,
}: {
  v: View
  selected: string | null
  today: string
}) {
  const dates = [
    today,
    v.latestReady,
    ...v.pos.flatMap((p) => [p.promised, p.current, p.ackAt]),
  ].filter((d): d is string => !!d)
  const start = Math.min(...dates.map(t)) - 3 * DAY
  const weeks = Math.min(
    16,
    Math.max(4, Math.ceil((Math.max(...dates.map(t)) - start) / (7 * DAY)) + 1)
  )
  const at = (d: string) => (t(d) - start) / (7 * DAY)
  const axis = Array.from({ length: weeks }, (_, i) =>
    short(new Date(start + i * 7 * DAY).toISOString().slice(0, 10))
  )
  const rows: GanttRow[] = v.pos.map((p) => ({
    key: p.id,
    title: `${p.supplier.split(/\s+/)[0]} · ${p.number ?? 'PO'}`,
    titleText: `${p.supplier} ${p.number ?? ''}`,
    sub: `${p.lines} line${p.lines === 1 ? '' : 's'} · ${p.value} · ${RISK[p.risk]!.label}`,
    bars: [
      ...(p.ackAt && p.promised
        ? [{ start: at(p.ackAt), end: at(p.promised), kind: 'plan' as const, label: 'Plan' }]
        : []),
      ...(p.promised && p.current && p.slip > 0
        ? [
            {
              start: at(p.promised),
              end: at(p.current),
              kind: p.risk === 'late' ? ('late' as const) : ('slip' as const),
              label: `+${p.slip} d`,
            },
          ]
        : []),
    ],
    milestones: [
      ...(p.current
        ? [
            {
              at: at(p.current),
              kind: (p.slip > 0 ? 'warn' : 'due') as 'warn' | 'due',
              label: `Ready ${short(p.current)}`,
            },
          ]
        : []),
      ...(v.latestReady
        ? [
            {
              at: at(v.latestReady),
              kind: 'open' as const,
              label: `Latest ready ${short(v.latestReady)}`,
            },
          ]
        : []),
    ],
  }))
  const atRisk = v.pos.filter((p) => p.risk === 'at_risk' || p.risk === 'late')
  const worst = [...v.pos].filter((p) => p.buffer !== null).sort((a, b) => a.buffer! - b.buffer!)[0]
  const pick = v.pos.find((p) => p.id === selected) ?? v.pos[0]
  return (
    <div data-built="order-chasing" className="flex flex-col gap-4 px-6 py-5">
      <div className="grid grid-cols-4 gap-3">
        <Card
          eyebrow="Supplier POs"
          title={String(v.pos.length)}
          text={
            v.pos.every((p) => p.ackAt)
              ? 'All acknowledged'
              : `${v.pos.filter((p) => !p.ackAt).length} awaiting acknowledgement`
          }
        />
        <Card
          eyebrow="At risk"
          title={String(atRisk.length)}
          text={
            atRisk[0]
              ? `${atRisk[0].supplier.split(/\s+/)[0]} · ready ${atRisk[0].current ?? '—'}`
              : 'None'
          }
        />
        <Card
          eyebrow="Latest ready date"
          title={v.latestReady ? short(v.latestReady) : '—'}
          text={
            v.clientDate && v.transitDays !== null
              ? `${short(v.clientDate)} less ${v.transitDays} days freight`
              : 'No client delivery date'
          }
        />
        <Card
          eyebrow={worst ? `Buffer on ${worst.supplier.split(/\s+/)[0]}` : 'Buffer'}
          title={worst ? `${worst.buffer} days` : '—'}
          text={worst?.bufferAtPo !== null && worst ? `was ${worst.bufferAtPo} at PO` : ''}
        />
      </div>
      {rows.length ? (
        <Gantt
          axis={axis}
          today={at(today)}
          rows={rows}
          labelWidth={250}
          caption="Supplier ready dates against the latest ready date"
        />
      ) : null}
      {pick ? (
        <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-6">
          <section
            aria-label={`Chase log of ${pick.number ?? 'the PO'}`}
            className="flex flex-col gap-2"
          >
            <nav aria-label="Supplier POs" className="flex flex-wrap gap-1.5">
              {v.pos.map((p) => (
                <a
                  key={p.id}
                  href={`/orders/${v.orderRef}/suppliers?view=chasing&po=${p.id}`}
                  aria-current={p.id === pick.id ? 'page' : undefined}
                  className="io-focus rounded-io-pill"
                >
                  <Chip
                    tone={p.id === pick.id ? 'navy' : RISK[p.risk]!.tone}
                    label={`${p.supplier.split(/\s+/)[0]} · ${RISK[p.risk]!.label}`}
                  />
                </a>
              ))}
            </nav>
            <ul className="bg-io-card border-io-line rounded-io-card m-0 flex list-none flex-col border p-0 text-[12.5px]">
              {v.log
                .filter((e) => e.poId === pick.id)
                .map((e, i) => (
                  <li key={i} className="border-io-line border-b px-4 py-2 last:border-b-0">
                    <span className="font-medium">{KIND[e.kind] ?? e.kind}</span>
                    <span className="text-io-ink-2"> · {e.at.slice(0, 10)}</span>
                    {e.readyDate ? <span> · ready {short(e.readyDate)}</span> : null}
                    {e.text ? <span className="text-io-ink-2 block">{e.text}</span> : null}
                  </li>
                ))}
              {!v.log.some((e) => e.poId === pick.id) ? (
                <li className="text-io-ink-2 px-4 py-2">Nothing yet.</li>
              ) : null}
            </ul>
            {pick.unanswered ? (
              <p className="text-io-ink-2 m-0 text-[12px]">
                {pick.unanswered} chase{pick.unanswered === 1 ? '' : 's'} unanswered.
              </p>
            ) : null}
          </section>
          <Card
            eyebrow={`${pick.supplier.split(/\s+/)[0]} · ${pick.number ?? 'PO'} · ${pick.statusWord}`}
          >
            <ChaseControls orderRef={v.orderRef} poId={pick.id} />
          </Card>
        </div>
      ) : null}
    </div>
  )
}
