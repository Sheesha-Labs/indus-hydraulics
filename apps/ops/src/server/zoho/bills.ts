import 'server-only'
import { opsDb, Prisma } from '@indus/ops-db'
import type { ZohoClient } from './client'

/**
 * Zoho bills → supplier invoices and order costs (S26-T04, board 73; ADR-17: Zoho wins on money, read only here).
 * A bill whose reference or number names one of our PO numbers (INDUS/PO…) is that PO's supplier invoice: linked to
 * one already recorded by hand with the same number, else created; its amount becomes the order's supplier cost in
 * AED at the CBUAE rate of the bill date. A bill naming no PO is left for a person (it shows on month close as a
 * supplier bill not booked). Runs only once the Owner granted ZohoBooks.bills.READ.
 */
const PO = /INDUS\/PO\d+(?:-R\d+)?/i

export interface ZohoBillRow {
  bill_id: string
  bill_number?: string
  reference_number?: string
  date?: string
  total?: number
  currency_code?: string
  status?: string
  last_modified_time?: string
}

export async function billsGranted(): Promise<boolean> {
  const c = await opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { scopes: true, status: true },
  })
  return c?.status === 'connected' && (c.scopes ?? []).includes('ZohoBooks.bills.READ')
}

async function aedRate(currency: string, date: string): Promise<Prisma.Decimal | null> {
  if (currency === 'AED') return new Prisma.Decimal(1)
  const r = await opsDb.fxRate.findFirst({
    where: { currency, rateDate: { lte: new Date(`${date}T00:00:00Z`) } },
    orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
    select: { rateToAed: true },
  })
  return r?.rateToAed ?? null
}

/** One bill: matched to its PO and booked, or left (null). Idempotent by zohoBillId. */
export async function bookBill(
  b: ZohoBillRow
): Promise<'booked' | 'linked' | 'unmatched' | 'known'> {
  const known = await opsDb.supplierInvoice.findUnique({
    where: { zohoBillId: b.bill_id },
    select: { id: true },
  })
  if (known) return 'known'
  const ref = `${b.reference_number ?? ''} ${b.bill_number ?? ''}`.match(PO)?.[0]?.toUpperCase()
  if (!ref) return 'unmatched'
  const po = await opsDb.supplierPo.findFirst({
    where: { number: ref.replace(/-R\d+$/, '') },
    select: { id: true, supplierId: true, orderId: true, currency: true },
  })
  if (!po) return 'unmatched'
  const date = b.date ?? new Date().toISOString().slice(0, 10)
  const currency = (b.currency_code ?? po.currency).toUpperCase()
  const amount = new Prisma.Decimal((b.total ?? 0).toFixed(2))
  const rate = await aedRate(currency, date)
  return opsDb.$transaction(async (tx) => {
    const byNumber = b.bill_number
      ? await tx.supplierInvoice.findFirst({
          where: { supplierPoId: po.id, number: b.bill_number, zohoBillId: null },
          select: { id: true },
        })
      : null
    if (byNumber)
      await tx.supplierInvoice.update({
        where: { id: byNumber.id },
        data: { zohoBillId: b.bill_id },
      })
    else
      await tx.supplierInvoice.create({
        data: {
          supplierPoId: po.id,
          supplierId: po.supplierId,
          number: b.bill_number ?? null,
          amount,
          currency,
          receivedAt: new Date(`${date}T00:00:00Z`),
          status: 'received',
          zohoBillId: b.bill_id,
        },
      })
    const cost = await tx.orderCost.findFirst({
      where: { zohoBillId: b.bill_id },
      select: { id: true },
    })
    if (!cost)
      await tx.orderCost.create({
        data: {
          orderId: po.orderId,
          kind: 'supplier',
          label: `Bill ${b.bill_number ?? ''} · ${ref}`.trim(),
          actualAmount: amount,
          actualCurrency: currency,
          actualAed: rate ? amount.mul(rate).toDecimalPlaces(2) : null,
          zohoBillId: b.bill_id,
          bookedAt: new Date(),
          note: rate ? null : `No CBUAE rate for ${currency} on ${date}`,
        },
      })
    return byNumber ? 'linked' : 'booked'
  })
}

/** The newest bills (one page), each booked once. */
export async function pollBills(
  client: ZohoClient
): Promise<{ booked: number; unmatched: number }> {
  const r = await client.request<{ bills?: ZohoBillRow[] }>('GET', '/bills', {
    query: { per_page: 100, sort_column: 'last_modified_time', sort_order: 'D' },
  })
  let booked = 0
  let unmatched = 0
  for (const b of r.bills ?? []) {
    const out = await bookBill(b)
    if (out === 'booked' || out === 'linked') booked += 1
    else if (out === 'unmatched') unmatched += 1
  }
  return { booked, unmatched }
}
