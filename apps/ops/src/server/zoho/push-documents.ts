import 'server-only'
import { createHash } from 'node:crypto'
import {
  buildCreditNotePayload,
  buildInvoicePayload,
  zohoContentKey,
  type InvoiceForZoho,
  type InvoiceZohoContext,
  type VatTreatment,
  type ZohoContent,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { getSetting } from '../settings/get'
import { zohoClient, type ZohoClient } from './client'
import { zohoCustomerIdFor } from './mappers'
import type { PusherOutcome, PushKind } from './outbox'
import { runZohoPush } from './push'
import { ZohoError } from './types'

/**
 * The pushers behind the outbox (S26-T03, S27-T01/T03; ADR-17). Each reads its record, builds the payload from
 * client-side figures only, checks Zoho before creating (an existing number is linked, never duplicated), writes
 * zoho_object_map with the hash of the content it pushed (reconcile compares against it) and one zoho_sync_log row.
 *
 *   invoice       a sent tax invoice → a Zoho draft with our number, then marked sent (Zoho never emails it)
 *   credit_note   a sent credit note → a Zoho credit note against the invoice
 *   writeoff      the Owner's write-off → POST /invoices/{id}/writeoff; the invoice moves to written off after
 *   bank_charges  the Owner's absorb → the customer payment's bank charges; the invoice moves to paid after
 *   estimate, contact  S20/S21 pushers (push.ts)
 *
 * Under `zoho.pushMode` dry_run nothing is written to Zoho: the payload is logged and the item is skipped.
 */
const hashOf = (c: ZohoContent) => createHash('sha256').update(zohoContentKey(c)).digest('hex')
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)

async function log(row: {
  object: 'invoice' | 'credit_note' | 'payment_received'
  localId: string
  zohoId?: string | null
  summary: string
  status: 'dry_run' | 'done' | 'error'
  payload?: unknown
}): Promise<void> {
  await opsDb.zohoSyncLog.create({
    data: {
      direction: 'push',
      object: row.object,
      localType: 'client_invoice',
      localId: row.localId,
      zohoId: row.zohoId ?? null,
      summary: row.summary.slice(0, 500),
      status: row.status,
      ...(row.status === 'error' ? { error: row.summary.slice(0, 500) } : {}),
      ...(row.payload !== undefined
        ? {
            payload: row.payload as Prisma.InputJsonValue,
            payloadHash: hashOf(row.payload as ZohoContent),
          }
        : {}),
    },
  })
}

async function liveClient(): Promise<{ mode: 'dry_run' | 'live'; client: ZohoClient | null }> {
  const mode = (await getSetting('zoho')).pushMode
  try {
    const c = await zohoClient()
    return { mode, client: c.organisationId ? c : null }
  } catch (e) {
    if (
      e instanceof ZohoError &&
      (e.code === 'ZOHO_NOT_CONNECTED' || e.code === 'ZOHO_NOT_CONFIGURED')
    )
      return { mode, client: null }
    throw e
  }
}

async function taxIds(): Promise<Partial<Record<VatTreatment, string>>> {
  const rows = await opsDb.zohoMapping.findMany({
    where: { object: 'tax_rate', localKey: { in: ['standard', 'zero_rated'] } },
    select: { localKey: true, zohoId: true },
  })
  return Object.fromEntries(rows.map((r) => [r.localKey, r.zohoId]))
}

/** The Zoho view of a tax invoice or credit note: what it says, built from the record. */
export async function invoiceForZoho(invoiceId: string): Promise<{
  doc: InvoiceForZoho
  ctx: InvoiceZohoContext
  kind: string
  creditFor: string | null
  reason: string | null
  clientId: string
}> {
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      kind: true,
      number: true,
      issuedAt: true,
      createdAt: true,
      dueAt: true,
      currency: true,
      subtotal: true,
      advanceDeducted: true,
      vatTreatment: true,
      fxRateToAed: true,
      clientId: true,
      writeOffReason: true,
      disputeReason: true,
      creditNoteFor: { select: { number: true } },
      shipment: {
        select: {
          lines: {
            select: {
              qty: true,
              orderLine: {
                select: { lineNo: true, description: true, clientPartNo: true, rate: true },
              },
            },
          },
        },
      },
      order: {
        select: {
          id: true,
          clientPoNumber: true,
          paymentTermsText: true,
          lines: {
            select: { lineNo: true, description: true, clientPartNo: true, qty: true, rate: true },
          },
        },
      },
    },
  })
  const pi = await opsDb.clientInvoice.findFirst({
    where: { orderId: c.order.id, kind: 'proforma_advance', status: { not: 'void' } },
    select: { number: true },
  })
  const src =
    c.kind === 'credit_note'
      ? [
          {
            lineNo: 1,
            description: `Credit against ${c.creditNoteFor?.number ?? 'the invoice'}`,
            clientPartNo: null,
            qty: '1',
            rate: c.subtotal.toFixed(2),
          },
        ]
      : (c.shipment
          ? c.shipment.lines.map((l) => ({
              lineNo: l.orderLine.lineNo,
              description: l.orderLine.description,
              clientPartNo: l.orderLine.clientPartNo,
              qty: l.qty.toFixed(4),
              rate: l.orderLine.rate.toFixed(4),
            }))
          : c.order.lines.map((l) => ({
              lineNo: l.lineNo,
              description: l.description,
              clientPartNo: l.clientPartNo,
              qty: l.qty.toFixed(4),
              rate: l.rate.toFixed(4),
            }))
        ).sort((a, b) => a.lineNo - b.lineNo)
  const [customerId, taxes] = await Promise.all([zohoCustomerIdFor(c.clientId), taxIds()])
  return {
    kind: c.kind,
    clientId: c.clientId,
    creditFor: c.creditNoteFor?.number ?? null,
    reason: c.disputeReason ?? null,
    doc: {
      number: c.number,
      date: day(c.issuedAt) ?? day(c.createdAt)!,
      dueDate: day(c.dueAt),
      currency: c.currency,
      clientPo: c.order.clientPoNumber,
      vat: c.vatTreatment === 'zero_rated' ? 'zero_rated' : 'standard',
      lines: src.map((l) => ({
        description: l.description,
        partNumber: l.clientPartNo,
        qty: l.qty,
        rate: l.rate,
      })),
      advance:
        c.kind === 'tax_invoice' && !c.advanceDeducted.isZero()
          ? { ref: pi?.number ?? null, amount: c.advanceDeducted.toFixed(2) }
          : null,
    },
    ctx: {
      customerId: customerId ?? '',
      taxIds: taxes,
      exchangeRate: c.currency !== 'AED' && c.fxRateToAed ? c.fxRateToAed.toFixed(6) : null,
      terms: c.order.paymentTermsText,
    },
  }
}

async function ensureCustomer(clientId: string, mode: 'dry_run' | 'live'): Promise<string | null> {
  const existing = await zohoCustomerIdFor(clientId)
  if (existing || mode !== 'live') return existing
  const out = await runZohoPush({ type: 'contact', id: clientId })
  if (out.status === 'error') return null
  return zohoCustomerIdFor(clientId)
}

async function mapDone(
  invoiceId: string,
  module: 'invoices' | 'creditnotes',
  zohoId: string,
  number: string,
  content: ZohoContent
): Promise<void> {
  await opsDb.$transaction([
    opsDb.zohoObjectMap.upsert({
      where: { zohoModule_zohoId: { zohoModule: module, zohoId } },
      create: {
        opsType: 'client_invoice',
        opsId: invoiceId,
        zohoModule: module,
        zohoId,
        zohoNumber: number,
        opsVersionPushed: 1,
        payloadHash: hashOf(content),
      },
      update: {
        opsType: 'client_invoice',
        opsId: invoiceId,
        payloadHash: hashOf(content),
        opsVersionPushed: 1,
        updatedAt: new Date(),
      },
    }),
    opsDb.clientInvoice.update({
      where: { id: invoiceId },
      data: { zohoInvoiceId: zohoId, zohoSyncedAt: new Date() },
    }),
  ])
}

async function pushInvoiceOrCredit(invoiceId: string): Promise<PusherOutcome> {
  const { mode, client } = await liveClient()
  const v = await invoiceForZoho(invoiceId)
  const isCredit = v.kind === 'credit_note'
  const object = isCredit ? ('credit_note' as const) : ('invoice' as const)
  const customer = await ensureCustomer(v.clientId, mode)
  const ctx = { ...v.ctx, customerId: customer ?? '' }
  const built = isCredit
    ? buildCreditNotePayload(
        { ...v.doc, invoiceRef: v.creditFor ?? '', reason: v.reason ?? 'Credit note' },
        ctx
      )
    : buildInvoicePayload(v.doc, ctx)
  if (!built.ok) {
    await log({ object, localId: invoiceId, summary: built.error, status: 'error' })
    return { status: 'error', summary: built.error, kind: built.mapping ? 'mapping' : 'validation' }
  }
  const number = v.doc.number!
  if (mode === 'dry_run' || !client) {
    const summary = client
      ? `Dry run: would create ${isCredit ? 'credit note' : 'invoice'} ${number}`
      : `Dry run: ${number} built; Zoho not connected`
    await log({ object, localId: invoiceId, summary, status: 'dry_run', payload: built.payload })
    return { status: 'dry_run', summary }
  }
  if (client.readOnly)
    return { status: 'error', summary: 'Zoho Books is connected read-only.', kind: 'auth' }
  // Check before create: a document already holding the number is linked, never duplicated.
  if (isCredit) {
    const found = await client.getCreditNoteByNumber(number)
    const saved =
      found ??
      (await client.createCreditNote(
        built.payload as Parameters<ZohoClient['createCreditNote']>[0]
      ))
    await mapDone(invoiceId, 'creditnotes', saved.creditnote_id, number, built.payload)
    const summary = `${found ? 'Linked' : 'Created'} credit note ${number}`
    await log({
      object,
      localId: invoiceId,
      zohoId: saved.creditnote_id,
      summary,
      status: 'done',
      payload: built.payload,
    })
    return { status: 'done', zohoId: saved.creditnote_id, summary }
  }
  const found = await client.getInvoiceByNumber(number)
  const saved =
    found ??
    (await client.createInvoice(built.payload as Parameters<ZohoClient['createInvoice']>[0]))
  if (!found || found.status === 'draft') await client.markInvoiceSent(saved.invoice_id)
  await mapDone(invoiceId, 'invoices', saved.invoice_id, number, built.payload)
  const summary = `${found ? 'Linked' : 'Created'} invoice ${number}`
  await log({
    object,
    localId: invoiceId,
    zohoId: saved.invoice_id,
    summary,
    status: 'done',
    payload: built.payload,
  })
  return { status: 'done', zohoId: saved.invoice_id, summary }
}

/** Write-off and bank charges: the Zoho step; the invoice moves after it (invoice-lifecycle). */
async function pushInvoiceChange(
  kind: 'writeoff' | 'bank_charges',
  invoiceId: string
): Promise<PusherOutcome> {
  const { mode, client } = await liveClient()
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      number: true,
      zohoInvoiceId: true,
      writeOffReason: true,
      total: true,
      amountPaid: true,
      allocations: {
        orderBy: { payment: { receivedAt: 'desc' } },
        take: 1,
        select: { payment: { select: { zohoPaymentId: true } } },
      },
    },
  })
  const label = kind === 'writeoff' ? 'write-off' : 'bank charges'
  if (mode === 'dry_run' || !client) {
    const summary = `Dry run: would record the ${label} on ${c.number ?? 'the invoice'}`
    await log({
      object: kind === 'writeoff' ? 'invoice' : 'payment_received',
      localId: invoiceId,
      summary,
      status: 'dry_run',
    })
    return { status: 'dry_run', summary }
  }
  const { completeInvoiceChange } = await import('../money/invoice-lifecycle')
  if (kind === 'writeoff') {
    if (!c.zohoInvoiceId)
      return { status: 'error', summary: `${c.number} is not in Zoho yet`, kind: 'validation' }
    await client.writeOffInvoice(c.zohoInvoiceId, c.writeOffReason ?? 'Written off')
    await completeInvoiceChange(invoiceId, 'writeoff')
    await log({
      object: 'invoice',
      localId: invoiceId,
      zohoId: c.zohoInvoiceId,
      summary: `Wrote off ${c.number}`,
      status: 'done',
    })
    return { status: 'done', zohoId: c.zohoInvoiceId, summary: `Wrote off ${c.number}` }
  }
  const paymentId = c.allocations[0]?.payment.zohoPaymentId
  if (!paymentId)
    return { status: 'error', summary: 'The payment is not in Zoho yet', kind: 'validation' }
  const short = Number(c.total.sub(c.amountPaid).toFixed(2))
  await client.setPaymentBankCharges(paymentId, short)
  await completeInvoiceChange(invoiceId, 'bank_charges')
  const summary = `Bank charges of ${short.toFixed(2)} recorded on ${c.number}`
  await log({
    object: 'payment_received',
    localId: invoiceId,
    zohoId: paymentId,
    summary,
    status: 'done',
  })
  return { status: 'done', zohoId: paymentId, summary }
}

/** The outbox's pusher: every kind in one place. */
export async function pushOne(kind: PushKind, localId: string): Promise<PusherOutcome> {
  if (kind === 'estimate' || kind === 'contact') {
    const out = await runZohoPush({ type: kind, id: localId })
    return out.status === 'error'
      ? {
          status: 'error',
          summary: out.summary,
          kind: /mapped|not linked/i.test(out.summary) ? 'mapping' : 'validation',
        }
      : out.status === 'done'
        ? { status: 'done', zohoId: null, summary: out.summary }
        : { status: out.status, summary: out.summary }
  }
  if (kind === 'invoice' || kind === 'credit_note') return pushInvoiceOrCredit(localId)
  return pushInvoiceChange(kind, localId)
}
