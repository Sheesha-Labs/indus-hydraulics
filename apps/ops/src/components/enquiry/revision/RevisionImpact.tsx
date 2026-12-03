import type { Route } from 'next'
import { ButtonLink } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import type { Tone } from '@indus/ops-ui/types'
import type { RevisionView } from '../../../server/enquiry/revision/service'
import ApplyRevisionButton from './ApplyRevisionButton'

/**
 * Board 24 · Client revision · impact (S23-T01, Quotation tab): the diff (Line · Item · R1 · R2 · Change · Impact,
 * unchanged lines folded), the affected RFQs and what each is asked, and what happens to the quotation. One primary:
 * Apply revision. (copy decision) The board says the quotation "is marked superseded"; it stays live until the
 * revision is SENT (the quotation state machine), so the panel says so.
 */
const CHANGE: Record<string, { tone: Tone; label: string }> = {
  unchanged: { tone: 'n', label: 'Unchanged' },
  qty_up: { tone: 'warn', label: 'Qty up' },
  qty_down: { tone: 'acc', label: 'Qty down' },
  added: { tone: 'ok', label: 'Added' },
  removed: { tone: 'bad', label: 'Removed' },
  spec_changed: { tone: 'warn', label: 'Spec changed' },
}
const num = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 2 })

export default function RevisionImpact({
  v,
  showUnchanged,
}: {
  v: RevisionView
  showUnchanged: boolean
}) {
  const unchanged = v.impact.rows.filter((r) => r.change === 'unchanged')
  const rows = showUnchanged ? v.impact.rows : v.impact.rows.filter((r) => r.change !== 'unchanged')
  const base = `/enquiries/${v.enquiryRef}/quotation?revision=${v.label}`
  return (
    <div
      data-built="revision-impact"
      className="grid grid-cols-[minmax(0,1fr)_340px] gap-6 px-6 py-5"
    >
      <div className="flex min-w-0 flex-col gap-5">
        <p className="m-0 flex flex-wrap items-center gap-2 text-[12.5px]">
          <Chip
            tone={v.applied ? 'ok' : 'warn'}
            label={`Client revision ${v.label} · ${v.changes} change${v.changes === 1 ? '' : 's'}`}
          />
          <span className="text-io-ink-2">
            {v.applied ? `Applied ${v.appliedAt?.slice(0, 10)}` : 'Not applied yet'}
            {v.quotation?.number ? ` · against ${v.quotation.number}` : ''}
          </span>
        </p>
        {v.hasOrder ? (
          <output className="bg-io-warn-tint rounded-io-ctl block px-3 py-2 text-[12.5px]">
            This enquiry has an order. Client changes go through the order.
          </output>
        ) : null}
        {v.note ? <p className="text-io-ink-2 m-0 text-[13px]">“{v.note}”</p> : null}
        {v.diff.unsure.length ? (
          <section
            aria-label="Lines to confirm"
            className="bg-io-warn-tint rounded-io-card px-4 py-3"
          >
            <h2 className="io-eyebrow m-0 mb-2">Which line is this?</h2>
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
              {v.diff.unsure.map((u, i) => (
                <li key={i}>
                  “{u.revised.description}” could be line {u.candidates.join(' or ')}. Record the
                  revision again with the line chosen.
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section
          aria-label="Changes"
          className="bg-io-card border-io-line rounded-io-card overflow-hidden border"
        >
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="text-io-ink-3 border-io-line border-b text-left text-[10.5px] tracking-[0.1em] uppercase">
                <th className="px-4 py-3 font-medium">Line</th>
                <th className="px-2 py-3 font-medium">Item</th>
                <th className="px-2 py-3 text-right font-medium">
                  R{Number(v.label.slice(1)) - 1}
                </th>
                <th className="px-2 py-3 text-right font-medium">{v.label}</th>
                <th className="px-2 py-3 font-medium">Change</th>
                <th className="px-4 py-3 font-medium">Impact</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={r.lineId ?? `new-${i}`}
                  className="border-io-line border-b align-top last:border-b-0"
                >
                  <td className="text-io-ink-3 px-4 py-3 tabular-nums">{r.lineNo ?? 'new'}</td>
                  <td className="px-2 py-3">{r.item}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{num(r.r1Qty)}</td>
                  <td className="px-2 py-3 text-right font-medium tabular-nums">{num(r.r2Qty)}</td>
                  <td className="px-2 py-3">
                    <Chip tone={CHANGE[r.change]!.tone} label={CHANGE[r.change]!.label} />
                  </td>
                  <td className="text-io-ink-2 px-4 py-3">{r.impactText}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {unchanged.length ? (
            <p className="border-io-line m-0 border-t px-4 py-2.5 text-[12.5px]">
              <a
                className="text-io-ink-2 io-focus underline"
                href={showUnchanged ? base : `${base}&all=1`}
              >
                {showUnchanged
                  ? 'Hide unchanged lines'
                  : `+ ${unchanged.length} unchanged line${unchanged.length === 1 ? '' : 's'} hidden`}
              </a>
            </p>
          ) : null}
        </section>
      </div>
      <aside aria-label="What applying does" className="flex flex-col gap-5">
        <section aria-label="Affected RFQs" className="flex flex-col gap-2">
          <h2 className="io-eyebrow m-0">Affected RFQs</h2>
          {v.rfqs.length ? (
            <ul className="bg-io-card border-io-line rounded-io-card m-0 flex list-none flex-col border p-0 text-[13px]">
              {v.rfqs.map((r) => (
                <li key={r.rfqId} className="border-io-line border-b px-4 py-2.5 last:border-b-0">
                  <span className="font-medium">{r.rfqRef}</span>{' '}
                  <span className="text-io-ink-2">({r.sentence})</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-io-ink-2 m-0 text-[13px]">No supplier is affected.</p>
          )}
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            Only suppliers asked to re-quote, add or drop a line hear about it, in their own thread,
            after you approve each email in Review.
          </p>
        </section>
        <section aria-label="Quotation" className="flex flex-col gap-2">
          <h2 className="io-eyebrow m-0">Quotation</h2>
          <p className="bg-io-card border-io-line rounded-io-card m-0 border px-4 py-3 text-[13px] leading-[1.55]">
            {v.quotation?.number ?? 'The quotation'} stays live until {v.label} is sent;{' '}
            {v.impact.needsNewPrices
              ? `${v.label} is drafted when the revised supplier prices are in.`
              : `${v.label} is drafted as soon as the revision is applied.`}
          </p>
        </section>
        <div className="flex flex-col items-end gap-2">
          {v.applied ? (
            <ButtonLink variant="secondary" href={`/enquiries/${v.enquiryRef}/rfqs` as Route}>
              Open RFQs
            </ButtonLink>
          ) : (
            <ApplyRevisionButton
              enquiryRef={v.enquiryRef}
              label={v.label}
              disabled={v.hasOrder || v.diff.unsure.length > 0 || v.changes === 0}
            />
          )}
          {v.sourceThreadId ? (
            <ButtonLink variant="ghost" href={`/mail/all/${v.sourceThreadId}` as Route}>
              View source email
            </ButtonLink>
          ) : null}
        </div>
      </aside>
    </div>
  )
}
