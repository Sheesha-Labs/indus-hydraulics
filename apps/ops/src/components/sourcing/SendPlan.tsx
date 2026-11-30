import type { RfqSendPlan } from '@indus/ops-core'

/**
 * Board 136 · the send plan inside the Send supplier RFQs card (S12-T05; also board 105): one row per supplier with
 * From / Cc, the currency asked and the send time in the supplier's zone and in Dubai, first contact marked, and a
 * row whose identifier check has not passed called out.
 */
export default function SendPlan({ plan }: { plan: RfqSendPlan }) {
  return (
    <div data-part="send-plan" className="rounded-io-card border-io-line overflow-hidden border">
      <table className="text-io-ink w-full border-collapse text-[13px]">
        <thead className="bg-io-paper">
          <tr>
            {['Supplier', 'From / Cc', 'Ccy', 'Send time'].map((h) => (
              <th
                key={h}
                scope="col"
                className="io-eyebrow border-io-line border-b px-3.5 py-2.5 text-left"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {plan.rows.map((r) => (
            <tr key={r.recipientId} className="border-io-line border-b last:border-b-0">
              <td className="px-3.5 py-3 align-top">
                <span className="text-io-ink block font-medium">{r.supplier}</span>
                <span className="text-io-ink-3 block text-[12.5px]">{r.place}</span>
                {!r.passed ? (
                  <span className="text-io-bad block text-[12px]">{r.reason}</span>
                ) : null}
              </td>
              <td className="text-io-ink-3 px-3.5 py-3 align-top">
                {r.from}
                {r.cc ? ` / ${r.cc}` : ''}
              </td>
              <td className="px-3.5 py-3 align-top tabular-nums">{r.currency ?? '—'}</td>
              <td className="px-3.5 py-3 align-top">
                <span className="flex items-start justify-between gap-3">
                  <span className="tabular-nums">{r.sendLabel}</span>
                  {r.firstContact ? (
                    <span className="bg-io-accent-tint text-io-accent rounded-io-pill flex-none px-2.5 py-0.5 text-[12px]">
                      First contact
                    </span>
                  ) : null}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
