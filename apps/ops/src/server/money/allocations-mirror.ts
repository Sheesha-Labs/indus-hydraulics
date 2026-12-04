import 'server-only'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getCompanyLegalName } from '../settings/get'
import { upsertGeneratedTask } from '../tasks/generate'
import type { ZohoClient } from '../zoho/client'
import { applyAllocations } from './invoice-lifecycle'

/**
 * Zoho's allocations of a customer payment to our tax invoices (S27-T03, T06; ADR-17: Zoho wins on money).
 *
 *   mirrorInvoiceAllocations  the payment's detail is read from Zoho; each invoice it is applied to that Ops issued
 *                             becomes a payment_allocation (amount applied, in the invoice currency); a payment in
 *                             another currency than the invoice records the bank's rate on receipt and the AED
 *                             difference as FX (board 207 state 3); then each invoice moves through the machine
 *                             (part-paid, short-paid, paid). A payment held for the wrong entity never counts.
 *   holdWrongEntity           board 207 state 2: the client paid another legal entity; the payment is held, the
 *                             invoice is not marked paid, KB gets a task "Confirm with the bank"
 *   detectWrongEntity         the payee named on the payment (remittance) against our legal name from Settings
 */
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(llc|l\.l\.c|fze|fzco|fzc|ltd|limited|trading|co|company)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '')

export function sameEntity(payee: string, ours: string): boolean {
  const a = norm(payee)
  const b = norm(ours)
  return !!a && !!b && (a === b || a.includes(b) || b.includes(a))
}

export async function mirrorInvoiceAllocations(
  zohoPaymentId: string,
  client: ZohoClient
): Promise<{ allocated: number; invoices: string[] }> {
  const pay = await opsDb.paymentReceived.findUnique({
    where: { zohoPaymentId },
    select: { id: true, amount: true, currency: true, status: true, payeeEntity: true },
  })
  if (!pay) return { allocated: 0, invoices: [] }
  const z = await client.getCustomerPayment(zohoPaymentId)
  if (!z) return { allocated: 0, invoices: [] }
  const applied = (Array.isArray(z.invoices) ? (z.invoices as Array<Record<string, unknown>>) : [])
    .map((i) => ({ id: String(i.invoice_id ?? ''), amount: Number(i.amount_applied ?? 0) }))
    .filter((i) => i.id && i.amount > 0)
  const rate = typeof z.exchange_rate === 'number' && z.exchange_rate > 0 ? z.exchange_rate : null
  const ours = await opsDb.clientInvoice.findMany({
    where: { zohoInvoiceId: { in: applied.map((a) => a.id) }, kind: 'tax_invoice' },
    select: { id: true, zohoInvoiceId: true, currency: true, fxRateToAed: true },
  })
  if (!ours.length) return { allocated: 0, invoices: [] }
  const touched: string[] = []
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    for (const inv of ours) {
      const a = applied.find((x) => x.id === inv.zohoInvoiceId)!
      const amount = new Prisma.Decimal(a.amount.toFixed(2))
      // A payment in another currency than the invoice: the bank's rate on receipt, the AED difference as FX.
      const cross = pay.currency !== inv.currency && rate && inv.fxRateToAed
      const fx = cross
        ? pay.amount.mul(rate).sub(amount.mul(inv.fxRateToAed!)).toDecimalPlaces(2)
        : new Prisma.Decimal(0)
      await tx.paymentAllocation.upsert({
        where: { paymentId_invoiceId: { paymentId: pay.id, invoiceId: inv.id } },
        create: { paymentId: pay.id, invoiceId: inv.id, amount, fxDifferenceAed: fx },
        update: { amount, fxDifferenceAed: fx },
      })
      touched.push(inv.id)
    }
    const total = applied.reduce((s, a) => s + a.amount, 0)
    if (pay.status !== 'held_wrong_entity')
      await tx.paymentReceived.update({
        where: { id: pay.id },
        data: {
          status: total + 0.005 >= Number(pay.amount) ? 'allocated' : 'partially_allocated',
          ...(rate ? { bankRateToAed: new Prisma.Decimal(rate) } : {}),
        },
      })
  }, TX_OPTIONS)
  if (pay.payeeEntity) await detectWrongEntity(pay.id)
  for (const id of touched) await applyAllocations(id)
  return { allocated: touched.length, invoices: touched }
}

/** The payee on the payment is not us: held (board 207 state 2). Returns whether it was held. */
export async function detectWrongEntity(paymentId: string): Promise<boolean> {
  const [p, legal] = await Promise.all([
    opsDb.paymentReceived.findUniqueOrThrow({
      where: { id: paymentId },
      select: { payeeEntity: true, status: true },
    }),
    getCompanyLegalName(),
  ])
  if (!p.payeeEntity || !legal || p.status === 'held_wrong_entity') return false
  if (sameEntity(p.payeeEntity, legal)) return false
  await holdWrongEntity({ kind: 'system' }, paymentId, p.payeeEntity)
  return true
}

/** Hold a payment made to the wrong legal entity; the invoice stays unpaid; KB confirms with the bank. */
export async function holdWrongEntity(
  by: { kind: 'system' } | { kind: 'user'; id: string },
  paymentId: string,
  payee: string
): Promise<void> {
  const [p, legal, owner] = await Promise.all([
    opsDb.paymentReceived.findUniqueOrThrow({
      where: { id: paymentId },
      select: {
        amount: true,
        currency: true,
        status: true,
        client: { select: { name: true } },
        allocations: {
          select: {
            invoiceId: true,
            invoice: { select: { order: { select: { enquiryId: true } } } },
          },
        },
      },
    }),
    getCompanyLegalName(),
    opsDb.user.findFirst({ where: { role: 'owner', status: 'active' }, select: { id: true } }),
  ])
  if (p.status === 'held_wrong_entity') return
  const reason = `${p.client?.name ?? 'The client'} paid ${p.currency} ${p.amount.toFixed(2)} to '${payee.trim()}', not ${legal ?? 'us'}.`
  const enquiryId = p.allocations[0]?.invoice.order.enquiryId ?? null
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, by.kind === 'user' ? { kind: 'user', id: by.id } : { kind: 'system' })
    await writeTracked(
      tx,
      {
        actor: by.kind === 'user' ? { kind: 'user', id: by.id } : { kind: 'system' },
        enquiryId,
        subjectType: 'client_invoice',
        subjectId: p.allocations[0]?.invoiceId ?? paymentId,
        changes: [
          { field: 'payment', before: p.status, after: 'held_wrong_entity', kind: 'status' },
        ],
        note: reason,
      },
      (t) =>
        t.paymentReceived.update({
          where: { id: paymentId },
          data: { status: 'held_wrong_entity', heldReason: reason, payeeEntity: payee.trim() },
        })
    )
  }, TX_OPTIONS)
  if (owner) {
    const taskId = await opsDb.$transaction((tx) =>
      upsertGeneratedTask(tx, {
        sourceKey: `money:wrong-entity:${paymentId}`,
        title: 'Confirm with the bank',
        kind: 'confirm_with_bank',
        dueAt: new Date(),
        assigneeId: owner.id,
        enquiryId,
        subjectType: 'client_invoice',
        subjectId: p.allocations[0]?.invoiceId ?? null,
        notes: reason,
      })
    )
    if (taskId) await opsDb.paymentReceived.update({ where: { id: paymentId }, data: { taskId } })
  }
  for (const a of p.allocations) await applyAllocations(a.invoiceId)
}

/** The bank confirmed the payment is ours after all (the Owner): it counts again. */
export async function releaseWrongEntityHold(
  by: { id: string; role: string },
  paymentId: string
): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan releases a held payment.')
  const p = await opsDb.paymentReceived.findUniqueOrThrow({
    where: { id: paymentId },
    select: { status: true, allocations: { select: { invoiceId: true } } },
  })
  if (p.status !== 'held_wrong_entity') return
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await tx.paymentReceived.update({
      where: { id: paymentId },
      data: { status: p.allocations.length ? 'allocated' : 'unallocated', heldReason: null },
    })
  }, TX_OPTIONS)
  for (const a of p.allocations) await applyAllocations(a.invoiceId)
}
