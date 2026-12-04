import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { ChainView } from '../../../server/orders/matching'
import AckEntryForm from './AckEntryForm'
import ChainGrid from './ChainGrid'
import IssueActions from './IssueActions'

/**
 * Board 71 · Supplier order matching (S24-T05, T6): the PO switcher, the chain, the open differences with their
 * choices, the other differences and the payment gate.
 */
const STATUS: Record<string, string> = {
  open: 'Open',
  in_query: 'In query',
  resolved: 'Resolved',
  accepted: 'Accepted',
}

export default function MatchingView({
  orderRef,
  pos,
  v,
  isOwner,
}: {
  orderRef: string
  pos: Array<{ id: string; label: string; current: boolean; open: number }>
  v: ChainView
  isOwner: boolean
}) {
  const open = v.issues.filter((i) => i.status === 'open')
  const other = v.issues.filter((i) => i.status !== 'open')
  const base = `/orders/${orderRef}/suppliers?view=matching`
  return (
    <div data-built="order-matching" className="flex flex-col gap-4 px-6 py-5">
      <nav aria-label="Supplier POs" className="flex flex-wrap gap-1.5">
        {pos.map((p) => (
          <a
            key={p.id}
            href={`${base}&po=${p.id}`}
            aria-current={p.current ? 'page' : undefined}
            className="io-focus rounded-io-pill"
          >
            <Chip
              tone={p.current ? 'navy' : p.open ? 'warn' : 'ok'}
              label={`${p.label} · ${p.open ? `${p.open} to resolve` : 'matched'}`}
            />
          </a>
        ))}
      </nav>
      <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-6">
        <div className="flex min-w-0 flex-col gap-4">
          <ChainGrid v={v} />
          {v.lines.every((l) => !l.ack) ? (
            <Card eyebrow="The supplier’s document">
              <AckEntryForm
                orderRef={orderRef}
                poId={v.poId}
                lines={v.lines.map((l) => ({
                  position: l.position,
                  description: l.po.description,
                  qty: l.po.qty,
                  unitPrice: l.po.unitPrice,
                }))}
              />
            </Card>
          ) : null}
        </div>
        <aside aria-label="Differences and the payment gate" className="flex flex-col gap-4">
          {open.map((i) => (
            <Card key={i.id} eyebrow={`Difference · ${i.field.replace('_', ' ')}`}>
              <div className="flex flex-col gap-2 text-[12.5px]">
                <p className="m-0">
                  Our PO: <span className="font-medium">{i.expected ?? '—'}</span> · theirs:{' '}
                  <span className="font-medium">{i.found ?? '—'}</span>
                  {i.amountDelta ? (
                    <span className="text-io-ink-2">
                      {' '}
                      ({v.currency} {i.amountDelta})
                    </span>
                  ) : null}
                </p>
                <IssueActions orderRef={orderRef} issueId={i.id} isOwner={isOwner} />
              </div>
            </Card>
          ))}
          {other.length ? (
            <Card eyebrow="Other differences">
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
                {other.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-2">
                    <span>
                      {i.field.replace('_', ' ')} · {i.found ?? '—'}
                    </span>
                    <Chip
                      tone={i.status === 'in_query' ? 'warn' : 'ok'}
                      label={STATUS[i.status] ?? i.status}
                    />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          <Card eyebrow="Payment gate">
            <div className="flex flex-col gap-2 text-[12.5px]">
              <p className="m-0">
                The balance goes to Supplier payments only when every line here is matched or
                accepted.
              </p>
              <p className="m-0 tabular-nums">
                Lines matched {v.gate.linesMatched} of {v.gate.linesTotal} · charges matched{' '}
                {v.gate.chargesMatched} of {v.gate.chargesTotal}
              </p>
              <Chip
                tone={v.gate.open ? 'ok' : 'warn'}
                label={v.gate.open ? 'Gate open' : 'Gate closed'}
              />
            </div>
          </Card>
        </aside>
      </div>
    </div>
  )
}
