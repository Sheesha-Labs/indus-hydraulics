import 'server-only'
import { dueDateFromTerms, invoiceAmounts, vatRows, type VatRow } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'

/**
 * Board 46 · invoicing (S26-T03). A tax invoice is drafted per delivered shipment (or for the whole order): the lines
 * of that shipment at the client's rates, VAT standard or zero-rated with the AED amount at the CBUAE rate of the
 * invoice date, the advance received deducted as a negative line up to the invoice's total (the rest carries to the
 * next one), and the due date from the order's payment terms.
 *
 * Sending is the Owner's and is gated on Zoho: the tax invoice number must equal Zoho's next, so approval needs the
 * Zoho connection with invoice write access (setting invoices.zohoScopes, granted by the Owner after deploy) and the
 * numbering continuity check. Until then drafts work and the send is refused with the reason.
 */
type Actor = { id: string; role: 'owner' | 'helper' }
const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)
const today = () => new Date().toISOString().slice(0, 10)

export interface ZohoInvoiceGate {
  ok: boolean
  reason: string | null
  missingScopes: string[]
}

/** Can a tax invoice be numbered and sent now? Zoho connected, live, and the invoice scopes granted. */
export async function zohoInvoiceGate(): Promise<ZohoInvoiceGate> {
  const [c, [inv, zoho]] = await Promise.all([
    opsDb.integrationConnection.findUnique({
      where: { provider: 'zoho_books' },
      select: { status: true, scopes: true, readOnly: true },
    }),
    getSettings(['invoices', 'zoho'] as const),
  ])
  const missing = inv.zohoScopes.filter((s) => !(c?.scopes ?? []).includes(s))
  if (!c || c.status !== 'connected')
    return { ok: false, reason: 'Zoho Books is not connected', missingScopes: missing }
  if (missing.length || c.readOnly)
    return {
      ok: false,
      reason: 'Zoho invoice access has not been granted yet',
      missingScopes: missing,
    }
  if (zoho.pushMode !== 'live')
    return {
      ok: false,
      reason: 'Zoho push is in dry run: invoices are not numbered from Zoho yet',
      missingScopes: [],
    }
  return { ok: true, reason: null, missingScopes: [] }
}

export interface InvoiceDraftView {
  id: string
  status: string
  shipmentLabel: string | null
  dnNumber: string | null
  currency: string
  lines: Array<{ lineNo: number; description: string; qty: string; rate: string; amount: string }>
  vatTreatment: string | null
  rows: VatRow[]
  amounts: ReturnType<typeof invoiceAmounts>
  piNumber: string | null
  dueAt: string | null
  dueText: string
  fxRate: string | null
  fxRateDate: string | null
}

export interface InvoicesView {
  ref: string
  orderId: string
  currency: string
  gate: ZohoInvoiceGate
  shipments: Array<{ id: string; label: string; delivered: boolean; invoiced: boolean }>
  drafts: InvoiceDraftView[]
  /** S27: credit notes drafted against a sent invoice, waiting for the Owner's send. */
  creditDrafts: Array<{ id: string; against: string; amount: string; reason: string }>
  /** S27: sent tax invoices a credit note can correct. */
  issued: Array<{ id: string; number: string; status: string; subtotal: string }>
  receivables: Array<{ label: string; amount: string; status: string }>
  outstanding: string
}

const DELIVERED = ['delivered', 'delivered_with_remarks', 'partially_delivered']

async function usdOrCcyRate(
  currency: string,
  date: string
): Promise<{ rate: string; date: string } | null> {
  if (currency === 'AED') return null
  const r = await opsDb.fxRate.findFirst({
    where: { currency, rateDate: { lte: new Date(`${date}T00:00:00Z`) } },
    orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
    select: { rateToAed: true, rateDate: true },
  })
  return r ? { rate: r.rateToAed.toFixed(4), date: key(r.rateDate)! } : null
}

export async function invoicesView(ref: string): Promise<InvoicesView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      currency: true,
      shipments: {
        where: { status: { not: 'cancelled' } },
        orderBy: { seq: 'asc' },
        select: { id: true, label: true, status: true },
      },
      clientInvoices: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          kind: true,
          status: true,
          number: true,
          shipmentId: true,
          total: true,
          amountDue: true,
          amountPaid: true,
          subtotal: true,
          disputeReason: true,
          creditNoteFor: { select: { number: true } },
        },
      },
    },
  })
  if (!o) return null
  const [gate, drafts] = await Promise.all([
    zohoInvoiceGate(),
    Promise.all(
      o.clientInvoices
        .filter((c) => c.kind === 'tax_invoice' && c.status === 'draft')
        .map((c) => draftView(c.id))
    ),
  ])
  const open = o.clientInvoices.filter((c) => c.status !== 'void' && c.kind !== 'credit_note')
  return {
    ref: o.ref,
    orderId: o.id,
    currency: o.currency,
    gate,
    shipments: o.shipments.map((s) => ({
      id: s.id,
      label: s.label,
      delivered: DELIVERED.includes(s.status),
      invoiced: o.clientInvoices.some(
        (c) => c.kind === 'tax_invoice' && c.status !== 'void' && c.shipmentId === s.id
      ),
    })),
    drafts,
    creditDrafts: o.clientInvoices
      .filter((c) => c.kind === 'credit_note' && c.status === 'draft')
      .map((c) => ({
        id: c.id,
        against: c.creditNoteFor?.number ?? '',
        amount: c.total.toFixed(2),
        reason: c.disputeReason ?? '',
      })),
    issued: o.clientInvoices
      .filter((c) => c.kind === 'tax_invoice' && c.number && !['draft', 'void'].includes(c.status))
      .map((c) => ({
        id: c.id,
        number: c.number!,
        status: c.status,
        subtotal: c.subtotal.toFixed(2),
      })),
    receivables: open.map((c) => ({
      label: `${c.kind === 'proforma_advance' ? 'Advance' : c.kind === 'credit_note' ? 'Credit note' : 'Tax invoice'} ${c.number ?? '(draft)'}`,
      amount: c.amountDue.toFixed(2),
      status: c.status,
    })),
    outstanding: open
      .filter((c) => c.kind === 'tax_invoice')
      .reduce((s, c) => s.add(c.amountDue).sub(c.amountPaid), new Prisma.Decimal(0))
      .toFixed(2),
  }
}

async function draftView(id: string): Promise<InvoiceDraftView> {
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      status: true,
      currency: true,
      subtotal: true,
      vatAmount: true,
      advanceDeducted: true,
      dueAt: true,
      vatTreatment: true,
      fxRateToAed: true,
      fxRateDate: true,
      shipment: {
        select: {
          id: true,
          label: true,
          lines: {
            select: {
              qty: true,
              orderLine: { select: { lineNo: true, description: true, rate: true } },
            },
          },
        },
      },
      order: {
        select: {
          id: true,
          paymentTermsText: true,
          lines: { select: { lineNo: true, description: true, qty: true, rate: true } },
        },
      },
    },
  })
  const [dn, pi] = await Promise.all([
    c.shipment
      ? opsDb.document.findFirst({
          where: {
            kind: 'delivery_note',
            subjectType: 'shipment',
            subjectId: c.shipment.id,
            status: { in: ['approved', 'sent'] },
          },
          select: { number: true },
        })
      : null,
    opsDb.clientInvoice.findFirst({
      where: { orderId: c.order.id, kind: 'proforma_advance', status: { not: 'void' } },
      select: { number: true },
    }),
  ])
  const src = c.shipment
    ? c.shipment.lines.map((l) => ({
        lineNo: l.orderLine.lineNo,
        description: l.orderLine.description,
        qty: l.qty,
        rate: l.orderLine.rate,
      }))
    : c.order.lines.map((l) => ({
        lineNo: l.lineNo,
        description: l.description,
        qty: l.qty,
        rate: l.rate,
      }))
  const lines = src
    .sort((a, b) => a.lineNo - b.lineNo)
    .map((l) => ({
      lineNo: l.lineNo,
      description: l.description,
      qty: l.qty.toFixed(2),
      rate: l.rate.toFixed(2),
      amount: l.qty.mul(l.rate).toFixed(2),
    }))
  const mode =
    c.vatTreatment === 'zero_rated'
      ? 'zero_rated_export'
      : c.vatTreatment === 'mixed'
        ? 'mixed'
        : 'standard'
  const rows = vatRows(
    mode,
    c.subtotal.toFixed(2),
    mode === 'mixed' ? '0' : c.subtotal.toFixed(2),
    c.fxRateToAed?.toFixed(4),
    c.currency
  )
  return {
    id: c.id,
    status: c.status,
    shipmentLabel: c.shipment?.label ?? null,
    dnNumber: dn?.number ?? null,
    currency: c.currency,
    lines,
    vatTreatment: c.vatTreatment,
    rows,
    amounts: invoiceAmounts({
      subtotal: c.subtotal.toFixed(4),
      vat: c.vatAmount.toFixed(4),
      advanceAvailable: c.advanceDeducted.toFixed(4),
    }),
    piNumber: pi?.number ?? null,
    dueAt: key(c.dueAt),
    dueText: c.order.paymentTermsText ?? 'Due on receipt',
    fxRate: c.fxRateToAed?.toFixed(4) ?? null,
    fxRateDate: key(c.fxRateDate),
  }
}

/** Draft the tax invoice of a delivered shipment (or the whole order): amounts, VAT, advance, due date, FX. */
export async function draftTaxInvoice(
  by: Actor,
  i: { orderRef: string; shipmentId: string | null }
): Promise<string> {
  const o = await opsDb.order.findUnique({
    where: { ref: i.orderRef },
    select: {
      id: true,
      enquiryId: true,
      clientId: true,
      currency: true,
      vatAmount: true,
      paymentTermsText: true,
      lines: { select: { qty: true, rate: true } },
      shipments: {
        select: {
          id: true,
          status: true,
          deliveredAt: true,
          mode: true,
          lines: { select: { qty: true, orderLine: { select: { rate: true } } } },
        },
      },
      clientInvoices: {
        select: {
          kind: true,
          status: true,
          shipmentId: true,
          amountPaid: true,
          advanceDeducted: true,
        },
      },
    },
  })
  if (!o) throw new SafeError('That order was not found.')
  const ship = i.shipmentId ? o.shipments.find((s) => s.id === i.shipmentId) : null
  if (i.shipmentId && !ship) throw new SafeError('That shipment is not on this order.')
  if (ship && !DELIVERED.includes(ship.status))
    throw new SafeError('Invoice a shipment once it is delivered with its signed copy.')
  if (
    o.clientInvoices.some(
      (c) =>
        c.kind === 'tax_invoice' && c.status !== 'void' && c.shipmentId === (i.shipmentId ?? null)
    )
  )
    throw new SafeError('This shipment already has a tax invoice.')
  const subtotal = ship
    ? ship.lines.reduce((s, l) => s.add(l.qty.mul(l.orderLine.rate)), new Prisma.Decimal(0))
    : o.lines.reduce((s, l) => s.add(l.qty.mul(l.rate)), new Prisma.Decimal(0))
  const treatment: 'standard' | 'zero_rated' = o.vatAmount.isZero() ? 'zero_rated' : 'standard'
  const vat =
    treatment === 'standard' ? subtotal.mul('0.05').toDecimalPlaces(2) : new Prisma.Decimal(0)
  const advancePaid = o.clientInvoices
    .filter((c) => c.kind === 'proforma_advance' && c.status !== 'void')
    .reduce((s, c) => s.add(c.amountPaid), new Prisma.Decimal(0))
  const advanceUsed = o.clientInvoices
    .filter((c) => c.kind === 'tax_invoice' && c.status !== 'void')
    .reduce((s, c) => s.add(c.advanceDeducted), new Prisma.Decimal(0))
  const amounts = invoiceAmounts({
    subtotal: subtotal.toFixed(4),
    vat: vat.toFixed(4),
    advanceAvailable: advancePaid.sub(advanceUsed).toFixed(4),
  })
  const date = today()
  const due = dueDateFromTerms({
    invoiceDate: date,
    deliveredDate: key(ship?.deliveredAt ?? null),
    paymentTerms: o.paymentTermsText,
  })
  const fx = await usdOrCcyRate(o.currency, date)
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const c = await tx.clientInvoice.create({
      data: {
        kind: 'tax_invoice',
        orderId: o.id,
        shipmentId: ship?.id ?? null,
        clientId: o.clientId,
        currency: o.currency,
        subtotal: new Prisma.Decimal(amounts.subtotal),
        vatAmount: new Prisma.Decimal(amounts.vat),
        vatAmountAed: fx
          ? new Prisma.Decimal(amounts.vat).mul(fx.rate).toDecimalPlaces(2)
          : new Prisma.Decimal(amounts.vat),
        fxRateToAed: fx ? new Prisma.Decimal(fx.rate) : null,
        fxRateDate: fx ? new Date(`${fx.date}T00:00:00Z`) : null,
        total: new Prisma.Decimal(amounts.total),
        advanceDeducted: new Prisma.Decimal(amounts.advanceDeducted),
        amountDue: new Prisma.Decimal(amounts.amountDue),
        dueAt: new Date(`${due.dueDate}T00:00:00Z`),
        vatTreatment: treatment,
        status: 'draft',
      },
      select: { id: true },
    })
    // S27-T05: a zero-rated (export) invoice needs its export evidence; month close checks it.
    if (treatment === 'zero_rated') {
      const modes = ship ? [ship.mode] : o.shipments.map((s) => s.mode)
      const air = modes.some(
        (m) => m === 'air_consolidation' || m === 'air_express' || m === 'courier'
      )
      await tx.exportEvidence.createMany({
        data: [
          { invoiceId: c.id, kind: air ? 'air_waybill' : 'bill_of_lading' },
          { invoiceId: c.id, kind: 'exit_certificate' },
        ],
        skipDuplicates: true,
      })
    }
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: o.enquiryId,
        subjectType: 'client_invoice',
        subjectId: c.id,
        changes: [{ field: 'status', before: null, after: 'draft', kind: 'status' }],
        note: `Tax invoice drafted: ${o.currency} ${amounts.amountDue} due ${due.dueDate}`,
      },
      async () => undefined
    )
    return c.id
  }, TX_OPTIONS)
}

/** Board 46 "Send invoice" / "Send credit note" (the Owner's): numbered in step with Zoho, sent after the undo window. */
export async function approveTaxInvoice(
  by: Actor,
  invoiceId: string
): Promise<{ outboundId: string; number: string; undoUntil: string }> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan sends a tax invoice.')
  const { approveAndSendClientDoc } = await import('./invoice-send')
  return approveAndSendClientDoc(by, invoiceId)
}

/** Discard a draft tax invoice (never numbered, so it is simply voided). */
export async function discardDraftInvoice(by: Actor, invoiceId: string): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const c = await tx.clientInvoice.findUnique({
      where: { id: invoiceId },
      select: { status: true, order: { select: { enquiryId: true } } },
    })
    if (!c || c.status !== 'draft') throw new SafeError('Only a draft is discarded.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: c.order.enquiryId,
        subjectType: 'client_invoice',
        subjectId: invoiceId,
        changes: [{ field: 'status', before: 'draft', after: 'void', kind: 'status' }],
      },
      (t) => t.clientInvoice.update({ where: { id: invoiceId }, data: { status: 'void' } })
    )
  }, TX_OPTIONS)
}
