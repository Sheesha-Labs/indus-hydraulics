import { Chip } from '@indus/ops-ui/status'
import type { Tone } from '@indus/ops-ui/types'
import type { PoCheckState } from '../../../server/orders/po-check/load'
import CreateOrderButton from './CreateOrderButton'
import PoDecision from './PoDecision'

/**
 * Board 69 · PO check (S22-T04, T6 inside the T2 cockpit): the PO's lines and terms against our quotation with a
 * decision per difference; the rail's late-delivery note, the margin on the order (masked for a Helper without
 * margins) and what creating the order will do; the footer's one primary, Create order.
 */
const CHECK: Record<string, { tone: Tone; label: string }> = {
  match: { tone: 'ok', label: 'Match' },
  quantity: { tone: 'warn', label: 'Quantity' },
  rate: { tone: 'warn', label: 'Rate' },
  added: { tone: 'warn', label: 'Added' },
  not_ordered: { tone: 'n', label: 'Not ordered' },
}
const TERM: Record<string, string> = {
  payment: 'Payment',
  delivery: 'Delivery',
  late_delivery: 'Late delivery',
  documents: 'Documents',
  inspection: 'Inspection',
  warranty: 'Warranty',
}
const num = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 2 })

export default function PoCheckView({
  s,
  isOwner,
  canSeeMargins,
}: {
  s: PoCheckState
  isOwner: boolean
  canSeeMargins: boolean
}) {
  const diffs =
    s.lines.filter((l) => l.check !== 'match').length + s.terms.filter((t) => !t.match).length
  const penalty = s.po.terms?.latePenalty
  const owner = (d: string) =>
    ['accept', 'ask_client', 'owner_decision', 'ours_applies', 'reject'].includes(d)
  return (
    <div data-built="po-check" className="flex flex-col gap-0">
      <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-6 px-6 py-5">
        <div className="flex min-w-0 flex-col gap-5">
          <p className="m-0 flex flex-wrap items-center gap-2 text-[12.5px]">
            <Chip
              tone={diffs ? 'warn' : 'ok'}
              label={
                diffs
                  ? `PO check · ${diffs} difference${diffs === 1 ? '' : 's'}`
                  : 'Everything matches'
              }
            />
            <span className="text-io-ink-2">
              Client PO {s.clientPoNumber ?? '—'}
              {s.clientPoDate ? ` · ${s.clientPoDate}` : ''} against {s.quotationNumber}
            </span>
          </p>
          {s.flags.includes('references_superseded') ? (
            <p className="bg-io-warn-tint rounded-io-ctl m-0 px-3 py-2 text-[12.5px]">
              The PO cites an earlier revision; it is compared with the latest, {s.quotationNumber}.
            </p>
          ) : null}
          <section
            aria-label="Lines"
            className="bg-io-card border-io-line rounded-io-card overflow-hidden border"
          >
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="text-io-ink-3 border-io-line border-b text-left text-[10.5px] tracking-[0.1em] uppercase">
                  <th className="px-4 py-3 font-medium">#</th>
                  <th className="px-2 py-3 font-medium">Line</th>
                  <th className="px-2 py-3 text-right font-medium">Quoted</th>
                  <th className="px-2 py-3 text-right font-medium">PO</th>
                  <th className="px-2 py-3 text-right font-medium">Quoted rate</th>
                  <th className="px-2 py-3 text-right font-medium">PO rate</th>
                  <th className="px-2 py-3 font-medium">Check</th>
                  <th className="px-4 py-3 font-medium">Resolution</th>
                </tr>
              </thead>
              <tbody>
                {s.lines.map((l) => (
                  <tr
                    key={l.key}
                    className={`border-io-line border-b align-top last:border-b-0 ${l.check === 'match' ? '' : 'bg-io-warn-tint'}`}
                  >
                    <td className="text-io-ink-3 px-4 py-3 tabular-nums">{l.lineNo ?? '+'}</td>
                    <td className="px-2 py-3">
                      {l.description}
                      {l.note ? (
                        <span className="text-io-ink-2 mt-1 block text-[12px]">{l.note}</span>
                      ) : null}
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums">{num(l.quotedQty)}</td>
                    <td className="px-2 py-3 text-right font-medium tabular-nums">
                      {num(l.poQty)}
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums">{num(l.quotedRate)}</td>
                    <td className="px-2 py-3 text-right tabular-nums">{num(l.poRate)}</td>
                    <td className="px-2 py-3">
                      <Chip tone={CHECK[l.check]!.tone} label={CHECK[l.check]!.label} />
                    </td>
                    <td className="px-4 py-3">
                      {l.check === 'match' ? null : (
                        <PoDecision
                          enquiryRef={s.enquiryRef}
                          poCheckId={s.id}
                          diffKey={l.key}
                          value={l.decision as never}
                          suggestion={(owner(l.suggestion) ? l.suggestion : 'accept') as never}
                          isOwner={isOwner}
                          options={['accept', 'ask_client', 'owner_decision']}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={8} className="px-4 py-3 text-right font-medium tabular-nums">
                    {s.currency} {num(s.quotedTotal)} quoted → {num(s.poTotal)} PO
                  </td>
                </tr>
              </tfoot>
            </table>
          </section>
          <section
            aria-label="Terms"
            className="bg-io-card border-io-line rounded-io-card overflow-hidden border"
          >
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="text-io-ink-3 border-io-line border-b text-left text-[10.5px] tracking-[0.1em] uppercase">
                  <th className="px-4 py-3 font-medium">Term</th>
                  <th className="px-2 py-3 font-medium">Our quotation</th>
                  <th className="px-2 py-3 font-medium">Client PO</th>
                  <th className="px-4 py-3 font-medium">Resolution</th>
                </tr>
              </thead>
              <tbody>
                {s.terms.map((t) => (
                  <tr
                    key={t.key}
                    className={`border-io-line border-b align-top last:border-b-0 ${t.match ? '' : t.suggestion === 'owner_decision' ? 'bg-io-bad-tint' : 'bg-io-warn-tint'}`}
                  >
                    <td className="px-4 py-3 font-medium">{TERM[t.term]}</td>
                    <td className="px-2 py-3">{t.ours ?? '—'}</td>
                    <td className="px-2 py-3">
                      {t.theirs ?? '—'}
                      {t.term === 'payment' && s.cash ? (
                        <span className="text-io-ink-2 mt-1 block text-[12px]">{s.cash}</span>
                      ) : null}
                      {t.sub ? (
                        <span className="text-io-ink-2 mt-1 block text-[12px]">{t.sub}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {t.match ? (
                        <Chip tone="ok" label="Match" />
                      ) : (
                        <PoDecision
                          enquiryRef={s.enquiryRef}
                          poCheckId={s.id}
                          diffKey={t.key}
                          value={t.decision as never}
                          suggestion={(owner(t.suggestion) ? t.suggestion : 'accept') as never}
                          isOwner={isOwner}
                          options={
                            t.term === 'warranty'
                              ? ['ours_applies', 'accept', 'ask_client']
                              : ['accept', 'ask_client', 'owner_decision']
                          }
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
        <aside aria-label="PO check summary" className="flex flex-col gap-5">
          {penalty ? (
            <section aria-label="Late-delivery penalty" className="flex flex-col gap-2">
              <h2 className="io-eyebrow m-0">Late-delivery penalty</h2>
              <p className="bg-io-bad-tint rounded-io-ctl m-0 px-4 py-3 text-[13px] leading-[1.55]">
                {penalty.text}
                {s.margins.maxPenalty !== null
                  ? ` (max ${s.currency} ${num(Math.round(s.margins.maxPenalty))})`
                  : ''}
                .
              </p>
              <p className="text-io-ink-2 m-0 text-[12.5px]">
                An owner decision goes to the Owner. The order can be created first; the
                acknowledgement waits for it.
              </p>
            </section>
          ) : null}
          {canSeeMargins ? (
            <section aria-label="Margin on the order" className="flex flex-col gap-2">
              <h2 className="io-eyebrow m-0">Margin on the order</h2>
              <dl className="border-io-line rounded-io-ctl m-0 grid grid-cols-[1fr_auto] gap-y-1.5 border px-4 py-3 text-[12.5px]">
                <dt>As quoted</dt>
                <dd className="m-0 text-right tabular-nums">
                  {s.margins.asQuoted === null ? '—' : `${s.margins.asQuoted}%`}
                </dd>
                <dt>As ordered</dt>
                <dd className="m-0 text-right tabular-nums">
                  {s.margins.asOrdered === null ? '—' : `${s.margins.asOrdered}%`}
                </dd>
                <dt>Worst case with penalty</dt>
                <dd className="text-io-bad m-0 text-right tabular-nums">
                  {s.margins.worstCase === null ? '—' : `${s.margins.worstCase}%`}
                </dd>
              </dl>
            </section>
          ) : null}
          <section aria-label={`Creating ${s.enquiryRef} will`} className="flex flex-col gap-2">
            <h2 className="io-eyebrow m-0">Creating {s.enquiryRef} will</h2>
            <ol className="m-0 flex list-none flex-col gap-2 p-0 text-[13px]">
              {[
                `Mark ${s.enquiryRef} won and record the PO`,
                'Draft the order acknowledgement (INDUS/OA)',
                'Draft the proforma for the advance',
                'Draft the supplier POs, held until the advance is received',
                'Tell the suppliers that were not chosen',
              ].map((t, n) => (
                <li key={t} className="grid grid-cols-[28px_1fr]">
                  <span className="text-io-ink-3 tabular-nums">
                    {String(n + 1).padStart(2, '0')}
                  </span>
                  {t}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
      <footer className="border-io-line bg-io-card sticky bottom-0 flex items-center justify-between gap-4 border-t px-6 py-4">
        <p className="text-io-ink-2 m-0 max-w-[460px] text-[12.5px]">
          Accepted differences print on the order acknowledgement as “Changes from{' '}
          {s.quotationNumber}”.
          {s.undecided.length
            ? ` ${s.undecided.length} difference${s.undecided.length === 1 ? '' : 's'} still to decide.`
            : ''}
        </p>
        {s.orderRef ? (
          <a
            href={`/orders/${s.orderRef}/confirmation`}
            className="text-io-accent io-focus rounded-io-tag text-[13px]"
          >
            Open {s.orderRef}
          </a>
        ) : (
          <CreateOrderButton
            enquiryRef={s.enquiryRef}
            poCheckId={s.id}
            disabled={s.undecided.length > 0}
          />
        )}
      </footer>
    </div>
  )
}
