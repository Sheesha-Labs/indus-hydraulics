import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { Tone } from '@indus/ops-ui/types'
import type { PaymentView as View } from '../../server/money/payments'
import { ApprovePayment, CopyInstruction, MarkPaid, RefreshChecks } from './PaymentControls'

/**
 * Board 204 · Supplier payment (S27-T04, X1 single approver): the checks with their evidence, the blocked card, the
 * instruction, and the Owner's Approve and Mark as paid. The Assistant prepares; it never pays.
 */
const TONE: Record<string, Tone> = { pass: 'ok', fail: 'bad', pending: 'warn', not_applicable: 'n' }
const WORD: Record<string, string> = {
  po_match: 'Matches the PO',
  proforma_or_invoice_match: 'Proforma or invoice matched',
  advance_paid: 'Advance paid',
  trigger_met: 'Payment trigger met',
  inspection_released: 'Inspection released',
  bank_verified: 'Bank details verified',
  screening_clear: 'Screening clear',
}

export default function PaymentView({ v, isOwner }: { v: View; isOwner: boolean }) {
  return (
    <div data-built="money-payment" className="flex flex-col gap-4 px-7 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="m-0 font-serif text-[30px] font-normal">
          Pay {v.supplierName.split(/\s+/)[0]} · {v.pct}% {v.kind}
        </h1>
        <Chip tone="n" label="Never by the Assistant" />
        <Chip
          tone={
            v.status === 'paid'
              ? 'ok'
              : v.status === 'blocked'
                ? 'bad'
                : v.status === 'approved'
                  ? 'acc'
                  : 'warn'
          }
          label={v.status.replace(/_/g, ' ')}
        />
        <span className="flex-1" />
        <RefreshChecks paymentId={v.id} />
        {isOwner && v.status === 'ready_for_approval' ? <ApprovePayment paymentId={v.id} /> : null}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-6">
        <Card
          eyebrow={`${v.poNumber ?? 'PO'} · ${v.currency} ${Number(v.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          items={v.checks.map((c) => ({
            key: c.key,
            title: WORD[c.key] ?? c.key,
            sub: c.detail,
            right: <Chip tone={TONE[c.status] ?? 'n'} label={c.status.replace('_', ' ')} />,
          }))}
        />
        <div className="flex flex-col gap-3">
          {v.status === 'blocked' ? (
            <Card eyebrow="Blocked" text={v.blockedReason ?? 'A check failed.'} />
          ) : null}
          <Card
            eyebrow="Payment instruction"
            pairs={[
              {
                label: 'Amount',
                value: `${v.currency} ${Number(v.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
              },
              { label: 'Beneficiary', value: v.bank?.beneficiary ?? '—' },
              { label: 'Bank', value: v.bank?.name ?? '—' },
              { label: 'IBAN', value: v.bank?.iban ?? '—' },
              { label: 'Reference', value: v.reference },
              ...(v.bankReference
                ? [{ label: 'Paid', value: `${v.paidAt?.slice(0, 10) ?? ''} · ${v.bankReference}` }]
                : []),
            ]}
            text="Krishan pays from the bank and enters the bank reference, or it is matched from Zoho."
          >
            <div className="flex flex-wrap gap-2">
              {v.bank ? <CopyInstruction paymentId={v.id} /> : null}
              {isOwner && v.status === 'approved' ? <MarkPaid paymentId={v.id} /> : null}
            </div>
          </Card>
          <Card text="The Assistant prepares checks, reminders and instructions. It never pays and never changes bank details." />
        </div>
      </div>
    </div>
  )
}
