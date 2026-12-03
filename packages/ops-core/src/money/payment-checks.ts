import { compare, sub, toDecimalString, type DecimalString } from './decimal'

/**
 * The checks on a supplier payment (S27-T04, board 204). Pure. Every check is pass, fail, pending or not applicable;
 * a payment is ready for the Owner only when none fails or is pending. A bank account inside its cooling-off, not
 * verified, superseded, or with a change request pending blocks it.
 */
export type PaymentCheckKey =
  | 'po_match'
  | 'proforma_or_invoice_match'
  | 'advance_paid'
  | 'trigger_met'
  | 'inspection_released'
  | 'bank_verified'
  | 'screening_clear'
export type PaymentCheckStatus = 'pass' | 'fail' | 'pending' | 'not_applicable'
export interface PaymentCheck {
  key: PaymentCheckKey
  status: PaymentCheckStatus
  detail: string
}

export interface PaymentCheckInput {
  kind: 'advance' | 'balance' | 'other'
  amount: DecimalString
  poTotal: DecimalString
  /** Already approved or paid on this PO. */
  approvedOnPo: DecimalString
  /** S24: the supplier's proforma or invoice matched (the payment gate is open). */
  matchingGateOpen: boolean
  /** The supplier invoice state, for a balance: matched / mismatch / missing. */
  supplierInvoice: 'matched' | 'mismatch' | 'missing' | null
  /**
   * S28 (board 200): a supplier invoice on this PO does not match it ("+EUR 1,100"); every payment on the PO is held
   * until the variance is queried away or accepted.
   */
  invoiceMismatch?: string | null
  advancePaid: boolean | null
  trigger: { kind: string; met: boolean; detail: string }
  inspection: { required: boolean; released: boolean }
  bank: {
    status: string
    superseded: boolean
    coolingOffUntil: string | null
    changePending: boolean
  } | null
  screening: { clear: boolean; checkedOn: string | null } | null
  valueUsd: DecimalString
  rescreenDays: number
  now: string
}

const DAY = 86_400_000

export function runPaymentChecks(i: PaymentCheckInput): PaymentCheck[] {
  const room = sub(i.poTotal, i.approvedOnPo)
  const checks: PaymentCheck[] = [
    compare(i.amount, room) <= 0
      ? {
          key: 'po_match',
          status: 'pass',
          detail: `Within the PO (${toDecimalString(room, 2)} left)`,
        }
      : {
          key: 'po_match',
          status: 'fail',
          detail: `More than the PO leaves (${toDecimalString(room, 2)})`,
        },
    i.invoiceMismatch
      ? {
          key: 'proforma_or_invoice_match',
          status: 'fail',
          detail: `Supplier invoice mismatch · ${i.invoiceMismatch} not on the PO`,
        }
      : i.kind === 'balance'
        ? i.supplierInvoice === 'matched'
          ? { key: 'proforma_or_invoice_match', status: 'pass', detail: 'Supplier invoice matched' }
          : i.supplierInvoice === 'mismatch'
            ? { key: 'proforma_or_invoice_match', status: 'fail', detail: 'Invoice mismatch hold' }
            : {
                key: 'proforma_or_invoice_match',
                status: 'pending',
                detail: 'Supplier invoice not received',
              }
        : i.matchingGateOpen
          ? {
              key: 'proforma_or_invoice_match',
              status: 'pass',
              detail: 'Proforma matched to the PO',
            }
          : {
              key: 'proforma_or_invoice_match',
              status: 'pending',
              detail: 'Match the supplier’s proforma first',
            },
    i.kind === 'balance'
      ? i.advancePaid === false
        ? { key: 'advance_paid', status: 'fail', detail: 'The advance has not been paid' }
        : {
            key: 'advance_paid',
            status: 'pass',
            detail: i.advancePaid ? 'Advance paid' : 'No advance on this PO',
          }
      : { key: 'advance_paid', status: 'not_applicable', detail: '' },
    i.trigger.met
      ? { key: 'trigger_met', status: 'pass', detail: i.trigger.detail }
      : { key: 'trigger_met', status: 'pending', detail: i.trigger.detail },
    !i.inspection.required
      ? { key: 'inspection_released', status: 'not_applicable', detail: 'No inspection on this PO' }
      : i.inspection.released
        ? { key: 'inspection_released', status: 'pass', detail: 'Inspection released' }
        : {
            key: 'inspection_released',
            status: i.kind === 'advance' ? 'not_applicable' : 'pending',
            detail: 'Inspection not released',
          },
    bankCheck(i),
    screenCheck(i),
  ]
  return checks
}

function bankCheck(i: PaymentCheckInput): PaymentCheck {
  const b = i.bank
  if (!b) return { key: 'bank_verified', status: 'fail', detail: 'No bank account on file' }
  if (b.changePending)
    return {
      key: 'bank_verified',
      status: 'fail',
      detail:
        'Payment can’t be approved while a bank change is unresolved. After a verified call-back, the first payment to new details waits 24 hours.',
    }
  if (b.superseded)
    return { key: 'bank_verified', status: 'fail', detail: 'The bank account was replaced' }
  if (b.status !== 'verified')
    return {
      key: 'bank_verified',
      status: 'fail',
      detail: 'The bank account is not verified by call-back',
    }
  if (b.coolingOffUntil && b.coolingOffUntil > i.now)
    return {
      key: 'bank_verified',
      status: 'fail',
      detail: `Cooling-off until ${b.coolingOffUntil}`,
    }
  return { key: 'bank_verified', status: 'pass', detail: 'Verified by call-back' }
}

function screenCheck(i: PaymentCheckInput): PaymentCheck {
  const s = i.screening
  if (!s?.checkedOn)
    return { key: 'screening_clear', status: 'pending', detail: 'Screening not run' }
  if (!s.clear) return { key: 'screening_clear', status: 'fail', detail: 'Screening found a match' }
  const limit = compare(i.valueUsd, '50000') > 0 ? Math.min(90, i.rescreenDays) : i.rescreenDays
  const age = Math.floor((Date.parse(i.now) - Date.parse(s.checkedOn)) / DAY)
  return age > limit
    ? { key: 'screening_clear', status: 'pending', detail: `Screened ${age} days ago; re-screen` }
    : { key: 'screening_clear', status: 'pass', detail: `Clear on ${s.checkedOn.slice(0, 10)}` }
}

/** Ready for the Owner: nothing failed or pending. Blocked: something failed. */
export function paymentReadiness(checks: readonly PaymentCheck[]): 'ready' | 'blocked' | 'pending' {
  if (checks.some((c) => c.status === 'fail')) return 'blocked'
  return checks.some((c) => c.status === 'pending') ? 'pending' : 'ready'
}

/** The payment instruction, with the IBAN masked to the last four for anyone but the Owner. */
export function maskIban(iban: string | null, full: boolean): string {
  if (!iban) return '—'
  const s = iban.replace(/\s+/g, '')
  return full ? s.replace(/(.{4})/g, '$1 ').trim() : `•••• ${s.slice(-4)}`
}
