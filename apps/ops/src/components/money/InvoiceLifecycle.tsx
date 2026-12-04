import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { InvoiceLifecycleView as View } from '../../server/money/invoice-lifecycle'
import {
  Absorb,
  ClearHold,
  Dispute,
  HoldWrongEntity,
  ReleaseHold,
  ResolveDispute,
} from './InvoiceControls'

/** Board 203 · Client invoice (S27-T03, X1): states row, allocation, short-paid rule, reminders, dispute, credit hold. */
const STATES = [
  'draft',
  'sent',
  'part_paid',
  'short_paid',
  'paid',
  'disputed',
  'overdue',
  'written_off',
] as const
const word = (s: string) => s.replace('_', '-').replace(/^./, (c) => c.toUpperCase())
const money = (ccy: string, v: string) =>
  `${ccy} ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function InvoiceLifecycle({
  v,
  no,
  isOwner,
}: {
  v: View
  no: string
  isOwner: boolean
}) {
  return (
    <div data-built="money-invoice" className="flex flex-col gap-4 px-7 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="m-0 font-serif text-[30px] font-normal">
          {v.number} · {v.clientName}
        </h1>
        <Chip
          tone={
            v.status === 'paid'
              ? 'ok'
              : v.status === 'overdue' || v.status === 'disputed'
                ? 'bad'
                : 'acc'
          }
          label={word(v.status)}
        />
      </div>
      <ol aria-label="States" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {STATES.map((s) => (
          <li key={s}>
            <Chip tone={s === v.status ? 'navy' : 'out'} label={word(s)} />
          </li>
        ))}
      </ol>
      <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-6">
        <div className="flex flex-col gap-3">
          <Card
            eyebrow="Allocation"
            pairs={[
              { label: 'Invoice total', value: money(v.currency, v.total) },
              ...(Number(v.advance) > 0
                ? [{ label: 'Advance allocated', value: money(v.currency, v.advance) }]
                : []),
              ...v.received.map((r) => ({
                label: `Received ${r.on}`,
                value: money(v.currency, r.amount),
              })),
              {
                label: 'Remaining',
                value: money(v.currency, v.allocation.remaining),
                ...(Number(v.allocation.remaining) > 0 ? { emphasis: 'bad' as const } : {}),
              },
              { label: 'Due', value: v.dueAt ?? '—' },
            ]}
          />
          {v.received.length && !['paid', 'written_off'].includes(v.status) ? (
            <div className="flex flex-col gap-1">
              {v.received.map((r) => (
                <HoldWrongEntity
                  key={r.paymentId}
                  no={no}
                  paymentId={r.paymentId}
                  label={`Received ${r.on}`}
                />
              ))}
            </div>
          ) : null}
          {v.held.map((h) => (
            <Card key={h.paymentId} eyebrow="Payment held · wrong entity" text={h.reason}>
              <p className="text-io-ink-2 m-0 text-[12.5px]">
                The invoice is not marked paid. Confirm with the bank; a task is on your list.
              </p>
              {isOwner ? <ReleaseHold no={no} paymentId={h.paymentId} /> : null}
            </Card>
          ))}
          {v.fx.map((f, n) => (
            <Card
              key={n}
              eyebrow="Paid in another currency"
              text={`Invoice ${v.currency} ${v.total}; ${v.clientName} paid ${f.paid}. Converted at the bank’s rate on receipt${f.rate ? ` (${f.rate})` : ''}; AED ${f.differenceAed} recorded as FX.`}
            />
          ))}
          {v.status === 'short_paid' ? (
            <Card
              eyebrow={`≥ ${v.shortPaidPct}% · counts as paid`}
              text={`${money(v.currency, v.allocation.shortBy)} short, ${(100 - Number(v.allocation.paidPct)).toFixed(2)}%: bank charges. Rule: ${v.shortPaidPct}% or more counts as paid for releases.`}
            >
              {isOwner ? (
                <Absorb no={no} invoiceId={v.id} what="absorb" label="Absorb as bank charges" />
              ) : null}
            </Card>
          ) : null}
          {v.status === 'disputed' ? (
            <Card eyebrow="Disputed · reminders frozen" text={v.disputeReason ?? ''}>
              <ResolveDispute no={no} invoiceId={v.id} />
            </Card>
          ) : ['sent', 'part_paid', 'overdue'].includes(v.status) ? (
            <Card eyebrow="Dispute">
              <Dispute no={no} invoiceId={v.id} />
            </Card>
          ) : null}
          {isOwner && (v.status === 'overdue' || v.status === 'disputed') ? (
            <Card
              eyebrow="Write off"
              text="Written off in Zoho first, with the reason; only then here."
            >
              <Absorb no={no} invoiceId={v.id} what="write_off" label="Write off" />
            </Card>
          ) : null}
        </div>
        <div className="flex flex-col gap-3">
          <Card
            eyebrow="Payment reminders"
            items={v.reminders.map((r) => ({
              key: r.step,
              title:
                r.step === 'call' ? 'Call task' : r.step.replace('minus', '−').replace('plus', '+'),
              right: `${r.dueOn} · ${r.status}`,
            }))}
            text={
              v.reminders.length
                ? 'Each reminder is drafted in Review for a person to send.'
                : 'Planned when the invoice is sent.'
            }
          />
          {v.creditHold.on ? (
            <Card
              eyebrow="Overdue · Credit hold"
              text={`${v.creditHold.reason ?? ''}. New quotations to ${v.clientName.split(/\s+/)[0]} need Krishan’s explicit approval.`}
            >
              {isOwner ? <ClearHold no={no} clientId={v.clientId} /> : null}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}
