import { Chip } from '@indus/ops-ui/status'
import type { Tone } from '@indus/ops-ui/types'
import type { ChainView } from '../../../server/orders/matching'

/**
 * Board 71 · the document chain (T6 grid): our PO against the supplier's acknowledgement or proforma, line by line,
 * then the price basis and the charges. Each cell prints its text and its state, so colour is never the only signal.
 */
const INVOICE: Record<ChainView['supplierInvoice'], { tone: Tone; label: string }> = {
  matched: { tone: 'ok', label: '✓ Matched' },
  mismatch: { tone: 'bad', label: 'Mismatch' },
  awaited: { tone: 'n', label: 'Awaited' },
}
const TONE: Record<string, { tone: Tone; label: string }> = {
  in_balance: { tone: 'ok', label: 'In balance' },
  mismatch: { tone: 'bad', label: 'Mismatch' },
  check: { tone: 'warn', label: 'Check' },
  known_change: { tone: 'acc', label: 'Known change' },
  missing: { tone: 'n', label: 'Not on their document' },
}

export default function ChainGrid({ v }: { v: ChainView }) {
  return (
    <section
      aria-label="Document chain"
      className="bg-io-card border-io-line rounded-io-card overflow-hidden border"
    >
      <table className="w-full border-collapse text-[12.5px]">
        <caption className="sr-only">
          Our purchase order {v.number ?? ''} against the supplier’s acknowledgement, line by line,
          then the price basis and charges.
        </caption>
        <thead>
          <tr className="text-io-ink-3 border-io-line border-b text-left text-[10.5px] tracking-[0.1em] uppercase">
            <th className="px-4 py-2.5 font-medium">#</th>
            <th className="px-2 py-2.5 font-medium">Our PO</th>
            <th className="px-2 py-2.5 font-medium">Supplier acknowledgement</th>
            <th className="px-4 py-2.5 font-medium">State</th>
            <th className="px-4 py-2.5 font-medium">Supplier invoice</th>
          </tr>
        </thead>
        <tbody>
          {v.lines.map((l) => (
            <tr key={l.position} className="border-io-line border-b align-top last:border-b-0">
              <td className="text-io-ink-3 px-4 py-2.5 tabular-nums">{l.position}</td>
              <td className="px-2 py-2.5">
                {l.po.description}
                <span className="text-io-ink-2 block tabular-nums">
                  {l.po.qty} × {v.currency} {l.po.unitPrice}
                  {l.po.readyDate ? ` · ready ${l.po.readyDate}` : ''}
                </span>
              </td>
              <td className="px-2 py-2.5">
                {l.ack ? (
                  <>
                    {l.ack.description ?? '—'}
                    <span className="text-io-ink-2 block tabular-nums">
                      {l.ack.qty ?? '—'} × {v.currency} {l.ack.unitPrice ?? '—'}
                      {l.ack.readyDate ? ` · ready ${l.ack.readyDate}` : ''}
                    </span>
                  </>
                ) : (
                  <span className="text-io-ink-3">Not recorded yet</span>
                )}
              </td>
              <td className="px-4 py-2.5">
                <Chip tone={TONE[l.tone]!.tone} label={TONE[l.tone]!.label} />
              </td>
              <td className="px-4 py-2.5">
                <Chip
                  tone={INVOICE[v.supplierInvoice].tone}
                  label={INVOICE[v.supplierInvoice].label}
                />
              </td>
            </tr>
          ))}
          <tr className="border-io-line border-t">
            <td className="text-io-ink-3 px-4 py-2.5">—</td>
            <td className="px-2 py-2.5">Price basis · {v.terms.ours.incoterm ?? '—'}</td>
            <td className="px-2 py-2.5">
              {v.terms.theirs ? (
                <>
                  {v.terms.theirs.incoterm ?? '—'}
                  {Object.entries(v.terms.theirs.charges)
                    .filter(([, a]) => a > 0)
                    .map(([k, a]) => (
                      <span key={k} className="text-io-ink-2 block tabular-nums">
                        {k} {v.currency} {a.toFixed(2)}
                      </span>
                    ))}
                </>
              ) : (
                <span className="text-io-ink-3">Not recorded yet</span>
              )}
            </td>
            <td className="px-4 py-2.5" />
            <td className="px-4 py-2.5" />
          </tr>
        </tbody>
      </table>
    </section>
  )
}
