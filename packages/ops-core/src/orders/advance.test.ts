import { describe, expect, it } from 'vitest'
import { matchAdvancePayment as match, planAdvanceReminders, type OpenAdvance } from './advance'

const pi = (o: Partial<OpenAdvance> = {}): OpenAdvance => ({
  invoiceId: 'pi1',
  number: 'INDUS/PI1042',
  clientId: 'c1',
  amountDue: 68909.4,
  currency: 'USD',
  clientPoNumber: 'PO-77/2026',
  quotationNumber: 'INDUS/Q26941',
  ...o,
})
const pay = (
  amount: number,
  reference: string | null,
  o: { currency?: string; clientId?: string | null } = {}
) => ({
  amount,
  currency: o.currency ?? 'USD',
  reference,
  clientId: o.clientId === undefined ? 'c1' : o.clientId,
})

describe('matchAdvancePayment', () => {
  it('96% with the PI number is a match; the shortfall is absorbed', () => {
    expect(match(pay(66153, 'Payment INDUS/PI 1042'), [pi()], 95)).toEqual({
      kind: 'match',
      invoiceId: 'pi1',
      pct: 96,
      absorbed: 2756.4,
      overpaid: false,
    })
  })
  it('94% is partial and the hold continues', () => {
    expect(match(pay(64774.84, 'INDUS/PI1042'), [pi()], 95)).toEqual({
      kind: 'partial',
      invoiceId: 'pi1',
      pct: 94,
    })
  })
  it('the client PO or our quotation number in the reference also match', () => {
    expect(match(pay(68909.4, 'po77 2026 advance'), [pi()], 95).kind).toBe('match')
    expect(match(pay(68909.4, 'ref indus q26941'), [pi()], 95).kind).toBe('match')
  })
  it('two open proformas on the same client PO are ambiguous', () => {
    const two = [pi(), pi({ invoiceId: 'pi2', number: 'INDUS/PI1043' })]
    expect(match(pay(68909.4, 'PO-77/2026'), two, 95)).toEqual({
      kind: 'ambiguous',
      invoiceIds: ['pi1', 'pi2'],
    })
  })
  it('an AED payment for a USD proforma is not matched', () => {
    expect(match(pay(253000, 'INDUS/PI1042', { currency: 'AED' }), [pi()], 95)).toEqual({
      kind: 'none',
      reason: 'currency_differs',
    })
  })
  it('one open proforma for the client matches without a reference; an overpayment is flagged', () => {
    expect(match(pay(70000, null), [pi()], 95)).toMatchObject({
      kind: 'match',
      overpaid: true,
      absorbed: 0,
    })
    expect(match(pay(70000, null, { clientId: null }), [pi()], 95)).toEqual({
      kind: 'none',
      reason: 'no_reference',
    })
    expect(match(pay(1, 'x', { clientId: 'other' }), [pi()], 95)).toEqual({
      kind: 'none',
      reason: 'no_open_proforma',
    })
  })
})

describe('planAdvanceReminders', () => {
  const cal = {
    country: 'AE',
    weekends: { default: [6, 0], byCountry: {} },
    holidays: [{ country: 'AE', date: '2026-12-02', kind: 'public_holiday' as const }],
  }
  it('day 0 is the request, then reminders on working days 7 and 14', () => {
    expect(planAdvanceReminders('2026-11-26', [0, 7, 14], cal)).toEqual([
      { step: 'request', dueOn: '2026-11-26' },
      { step: 'reminder_1', dueOn: '2026-12-08' },
      { step: 'reminder_2', dueOn: '2026-12-17' },
    ])
  })
  it('without a day 0 the first step is reminder_1', () => {
    expect(planAdvanceReminders('2026-11-26', [5], cal)).toEqual([
      { step: 'reminder_1', dueOn: '2026-12-04' },
    ])
  })
})
